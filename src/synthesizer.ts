import { join } from 'node:path';
import type { SpeechSynthesizerContext, SpeechSynthesizerImplementation, SpeechSynthesizerOpenInput, SpeechSynthesizerStream, Subscription } from '../../application';
import { Activity, ACTIVITY_PREFIX, type Readiness } from './activity.ts';
import { fetchAll, missing, removeAllBut, share } from './files.ts';
import { type Machine, messageOf } from './machine.ts';
import { EARLIER_MODEL, type Model, modelOf, MODELS } from './models.ts';
import { pcmOf } from './pcm.ts';
import { Preparation, type Prepared, Serial } from './preparing.ts';
import { firstPhraseOf, sentencesOf } from './sentences.ts';
import { sherpaOnnx } from './runtime.ts';
import { DEFAULT_SETTINGS, type Settings, SETTINGS_KEY, settingsOf, threadsFor } from './settings.ts';
import { type Speaker, Speakers } from './speakers.ts';
import { speakable } from './speakable.ts';
import { megabytes } from './text.ts';
import { english, type KokoroVoice, voiceFor } from './voices.ts';

// How long opening an utterance, or getting ready, waits for the settings
// before it goes on with what it has; and how long after a read of them that
// failed they are read again.
const SETTINGS_WAIT_MS = 3000;
const SETTINGS_AGAIN_MS = 60_000;
const READING = 'Reading the settings of Speech.';

const shortened = (text: string, longest = 60): string => (text.length <= longest ? text : `${text.slice(0, longest - 1)}…`);
const streamId = (): string => Math.random().toString(36).slice(2, 7).padEnd(5, '0');

const describeSettings = (settings: Settings, threads: number, model: Model): string =>
  `model ${model.title}, voice ${settings.voice === '' ? 'by language' : settings.voice}, speed ${settings.speed}, first phrase ${settings.firstPhraseEarly ? 'early' : 'whole'}, ${threads} threads${settings.threads === 0 ? ' (automatic)' : ''}`;

interface Spoken {
  model: Model;
  speaker: Speaker;
  voice: KokoroVoice;
  settings: Settings;
  input: SpeechSynthesizerOpenInput;
  activity: Activity;
  machine: Machine;
}

function utterance({ model, speaker, voice, settings, input, activity, machine }: Spoken): SpeechSynthesizerStream {
  const stream = streamId();
  const note = (kind: string, detail: string, extra: { ms?: number; audioMs?: number } = {}): void => void activity.record(stream, kind, detail, extra);
  const openedAt = machine.now();
  let held = '';
  let cancelled = false;
  let first = settings.firstPhraseEarly;
  let pieces = 0;
  let firstTextAt: number | null = null;
  let firstAudioAt: number | null = null;
  let audioMs = 0;
  const spoken: Promise<void>[] = [];
  activity.setVoice(voice.id);
  note('opened', `${voice.title} (${voice.id}), ${model.title}, speed ${settings.speed}, first phrase ${settings.firstPhraseEarly ? 'early' : 'whole'}`);

  // Audio as Kokoro makes it: the first of the utterance says how long it
  // took from its first text, and the first of each later piece whether the
  // audio before it would have run out first, though the piece was waiting.
  const made = (samples: Float32Array, rate: number, piece: number, queuedAt: number, firstOfPiece: boolean): Uint8Array => {
    const now = machine.now();
    const ms = (samples.length / rate) * 1000;
    if (firstAudioAt === null) {
      firstAudioAt = now;
      const after = now - (firstTextAt ?? openedAt);
      note('first-audio', `first audio after ${after} ms`, { ms: after });
    } else if (firstOfPiece) {
      const runsOut = firstAudioAt + audioMs;
      if (now > runsOut && queuedAt < runsOut) note('underrun', `piece ${piece} was ready ${Math.round(now - runsOut)} ms after the audio before it would have run out`, { ms: now - runsOut });
    }
    audioMs += ms;
    const audio = pcmOf(samples);
    note('published', `piece ${piece}: ${Math.round(ms)} ms of audio, ${audio.length} bytes`, { audioMs: ms });
    return audio;
  };

  const say = (text: string): void => {
    const words = speakable(text, speaker.known);
    if (!/[a-z]/i.test(words)) return;
    pieces += 1;
    const piece = pieces;
    const queuedAt = machine.now();
    note('queued', `piece ${piece}: "${shortened(text)}"`);
    spoken.push(speaker.speaking.run(async () => {
      if (cancelled) return;
      const began = machine.now();
      note('rendering', `piece ${piece}${began - queuedAt >= 10 ? `, after waiting ${began - queuedAt} ms for Kokoro` : ''}`);
      let sent = 0;
      let firstOfPiece = true;
      let publishing = Promise.resolve();
      const send = (samples: Float32Array, rate: number): void => {
        const audio = made(samples, rate, piece, queuedAt, firstOfPiece);
        firstOfPiece = false;
        publishing = publishing.then(async () => {
          if (cancelled) return;
          const taken = await input.publish({ audio });
          if (!taken.ok) {
            cancelled = true;
            note('error', `the audio was not taken: ${taken.message}`);
          }
        });
      };
      const generated = await speaker.tts.generateAsync({
        text: words,
        sid: voice.sid,
        speed: settings.speed,
        onProgress: ({ samples }) => {
          if (cancelled) return 0;
          sent += samples.length;
          send(samples.slice(), speaker.tts.sampleRate);
          return 1;
        },
      });
      const renderMs = machine.now() - began;
      const seconds = generated.samples.length / generated.sampleRate;
      note('rendered', `piece ${piece}: ${seconds.toFixed(2)} s of audio${seconds > 0 ? `, real-time factor ${(renderMs / 1000 / seconds).toFixed(2)}` : ''}`, { ms: renderMs, audioMs: seconds * 1000 });
      if (!cancelled && generated.samples.length > sent) send(generated.samples.slice(sent), generated.sampleRate);
      await publishing;
    }).catch((thrown: unknown) => {
      if (cancelled) return;
      cancelled = true;
      const message = `Kokoro could not speak: ${messageOf(thrown)}`;
      note('error', message);
      input.fail({ ok: false, message, retriable: true });
    }));
  };

  // What is held, spoken as whole sentences, the first of them perhaps cut
  // early, and what is left over at the end, when more is coming or not.
  const sayFrom = (ended: boolean): void => {
    if (first && held.trim() !== '') {
      const cut = firstPhraseOf(held, ended);
      if (cut === null) return;
      first = false;
      held = cut.rest;
      say(cut.phrase);
    }
    const { sentences, rest } = sentencesOf(held);
    held = rest;
    for (const sentence of sentences) say(sentence);
    if (ended) {
      held = '';
      say(rest);
    }
  };

  const sayHeld = async (kind: 'flush' | 'end'): Promise<void> => {
    note(kind, held.trim() === '' ? 'nothing held' : `"${shortened(held.trim())}" held`);
    sayFrom(true);
    await Promise.all(spoken);
    if (kind === 'end') note('ended', `${pieces} pieces, ${(audioMs / 1000).toFixed(2)} s of audio${cancelled ? ', stopped early' : ''}`, { ms: machine.now() - openedAt, audioMs });
  };

  return {
    sampleRate: speaker.tts.sampleRate,
    async write(text) {
      if (firstTextAt === null && text.trim() !== '') firstTextAt = machine.now();
      activity.received(stream, text.length);
      held += text;
      sayFrom(false);
    },
    flush: () => sayHeld('flush'),
    end: () => sayHeld('end'),
    async cancel() {
      note('cancel', `${held.length} chars held were dropped`);
      cancelled = true;
      held = '';
      await Promise.all(spoken);
      note('ended', `cancelled after ${pieces} pieces, ${(audioMs / 1000).toFixed(2)} s of audio`, { ms: machine.now() - openedAt, audioMs });
    },
  };
}

// Answers what promise answers, or undefined after ms, whichever is first.
const within = <T>(machine: Machine, promise: Promise<T>, ms: number): Promise<T | undefined> =>
  new Promise((done) => {
    const stop = machine.later(ms, () => done(undefined));
    void promise.then((value) => {
      stop();
      done(value);
    });
  });

const quietly = (subscribe: () => Subscription): Subscription => {
  try {
    return subscribe();
  } catch {
    return { unsubscribe() {} };
  }
};

// Kokoro on this worker: it installs sherpa-onnx in the application's own
// directory, downloads the model its settings name to a directory of the
// model's own in the engine's, and loads it with the American lexicon, all
// from the moment it mounts; the British one loads the first time a British
// voice speaks. It speaks with the settings in the store, following them as
// they change: another model is got ready in place of the one in use, whose
// files are removed only then, and until then it answers Unavailable, saying
// how far it has got, as a probe that answered ready would hide that. It
// records what it does in the store for the Speech activity panel.
export function kokoro(context: SpeechSynthesizerContext, machine: Machine, models: readonly Model[] = MODELS): SpeechSynthesizerImplementation {
  const { placed } = context.directories;
  const activity = new Activity(context.store, machine, context.currentWorker);
  let settings: Settings = settingsOf(DEFAULT_SETTINGS, models);
  let threads = threadsFor(settings, machine.cores);
  let current: { model: Model; preparation: Preparation<Speakers>; abort: AbortController; speakers: Speakers | null } | null = null;
  let spokeYet = false;
  let disposed = false;
  let stopAgain: () => void = () => undefined;
  // One model is got ready, or another's files removed, at a time, so a
  // model chosen again is never loaded while its files are being removed.
  const preparing = new Serial();
  const reading = new Serial();
  const loads = new Set<Promise<unknown>>();

  // Every other model's files, and those an earlier version kept in the
  // engine's directory itself, removed once nothing is loading from them,
  // and the memory of the one it spoke with before given up.
  const free = async (model: Model, signal: AbortSignal): Promise<void> => {
    await Promise.all(loads);
    machine.collect();
    const { removed, failed } = await removeAllBut(placed, model.id, signal);
    if (removed.length > 0) activity.record('', 'freed', `Removed from this worker, as ${model.title} is ready: ${removed.join(', ')}`);
    for (const each of failed) activity.record('', 'error', `Could not be removed from this worker: ${each}`);
  };

  const load = async (model: Model, signal: AbortSignal, report: (reason: string) => void): Promise<Prepared<Speakers>> => {
    const began = machine.now();
    const directory = join(placed, model.id);
    const unwanted = { ok: false as const, reason: `${model.title} is no longer the chosen model` };
    const failed = (reason: string): { ok: false; reason: string } => {
      if (signal.aborted) return unwanted;
      activity.record('', 'failed', reason, { ms: machine.now() - began });
      return { ok: false, reason };
    };
    if (signal.aborted) return unwanted;
    const tell = (reason: string): void => {
      report(reason);
      activity.record('', 'preparing', reason);
    };
    tell(`Getting ${model.title} ready on this worker.`);
    try {
      const runtime = await sherpaOnnx(machine, context.directories.private, tell);
      if (!runtime.ok) return failed(runtime.reason);
      const earlier = models.find(({ id }) => id === EARLIER_MODEL)?.files ?? [];
      await share(model.files, directory, [...models.filter((other) => other !== model).map(({ id, files }) => ({ directory: join(placed, id), files })), { directory: placed, files: earlier }]);
      const wanted = await missing(directory, model.files);
      if (wanted.length > 0) {
        const fetched = await fetchAll(machine, wanted, directory, (bytes, total) => {
          if (signal.aborted) return;
          const said = `${megabytes(bytes)} of ${megabytes(total)} MB`;
          report(`Downloading ${model.title} to this worker: ${said}.`);
          activity.progress('', 'downloading', `${model.title}: ${said}`);
        }, signal);
        if (!fetched.ok) return failed(fetched.reason);
      }
      if (signal.aborted) return unwanted;
      report(`Loading ${model.title} into memory.`);
      const speakers = new Speakers({ machine, activity, sherpa: runtime.sherpa, model, directory, threads: () => threads, loads });
      if (current !== null) current.speakers = speakers;
      const american = await speakers.of('us');
      if (signal.aborted) return unwanted;
      if (!american.ok) return american;
      warm(speakers);
      void preparing.run(() => free(model, signal));
      return { ok: true, value: speakers };
    } catch (thrown) {
      return failed(messageOf(thrown));
    }
  };

  // A British voice set as the voice loads the British lexicon at once,
  // rather than when it first speaks.
  const warm = (speakers: Speakers): void => {
    const accent = voiceFor(modelOf(settings.model, models).voices, null, '', settings.voice)?.accent;
    if (accent !== undefined) void speakers.of(accent);
  };

  // Gets model ready in place of the one in use.
  const prepare = (model: Model): void => {
    if (current !== null) {
      if (current.model === model) return;
      current.preparation.dispose();
      current.abort.abort();
      activity.record('', 'switching', `From ${current.model.title} to ${model.title}`);
    }
    const abort = new AbortController();
    const preparation = new Preparation<Speakers>(machine, model.title, (report) => preparing.run(() => load(model, abort.signal, report)), () => {
      if (current?.preparation === preparation) activity.setReadiness(model.id, readinessNow());
    });
    current = { model, preparation, abort, speakers: null };
    preparation.start();
  };
  const readinessNow = (): Readiness => {
    const probed = current?.preparation.probe() ?? { ready: false as const, reason: READING };
    return { ready: probed.ready, reason: probed.ready ? '' : probed.reason };
  };

  const apply = (next: Settings): void => {
    const nextThreads = threadsFor(next, machine.cores);
    if (JSON.stringify(next) === JSON.stringify(settings) && nextThreads === threads) return;
    const model = modelOf(next.model, models);
    settings = next;
    if (!spokeYet) activity.setVoice(next.voice);
    activity.record('', 'settings', describeSettings(next, nextThreads, model));
    const rethreaded = nextThreads !== threads;
    threads = nextThreads;
    if (current === null) return;
    if (current.model !== model) {
      prepare(model);
      return;
    }
    if (rethreaded) {
      current.speakers?.again();
      void Promise.all(loads).then(() => machine.collect());
    }
    const speakers = current.preparation.value();
    if (speakers !== null) warm(speakers);
  };
  const readSettings = (): Promise<void> => reading.run(async () => {
    if (disposed) return;
    stopAgain();
    let reason: string;
    try {
      const read = await context.store.getJson(SETTINGS_KEY);
      if (disposed) return;
      if (read.ok) {
        apply(settingsOf(read.value, models));
        return;
      }
      reason = read.message;
    } catch (thrown) {
      reason = messageOf(thrown);
    }
    activity.record('', 'error', `The settings could not be read, so those in use stay: ${reason}`);
    stopAgain = machine.later(SETTINGS_AGAIN_MS, () => void readSettings());
  });
  activity.setVoice(settings.voice);
  activity.setReadiness(settings.model, readinessNow());
  const settled = readSettings();
  const watches = [
    quietly(() => context.store.watch('settings/', (change) => {
      if (change.key === SETTINGS_KEY) void readSettings();
    })),
    quietly(() => context.store.watch(ACTIVITY_PREFIX, (change) => {
      if (change.key === activity.key && change.kind === 'deleted') activity.clear();
    })),
  ];
  const started = within(machine, settled, SETTINGS_WAIT_MS).then(() => {
    if (!disposed) prepare(modelOf(settings.model, models));
  });

  return {
    async probe() {
      const { ready, reason } = readinessNow();
      return ready ? { ready } : { ready, reason };
    },
    async voices() {
      return modelOf(settings.model, models).voices.all.map(({ id, title, languages }) => ({ id, title, languages }));
    },
    async open(input) {
      await started;
      const chosen = settings;
      const model = modelOf(chosen.model, models);
      const refused = (message: string): void => void activity.record('', 'error', message);
      const voice = voiceFor(model.voices, input.voice, input.language, chosen.voice);
      if (voice === null) {
        const message = `${model.title} has no voice ${input.voice}; its voices are ${model.voices.all.map(({ id }) => id).join(', ')}`;
        refused(message);
        return { ok: false, message, retriable: false, field: 'voice' };
      }
      if (!english(input.language)) {
        const message = `Kokoro speaks English alone here, not ${input.language}`;
        refused(message);
        return { ok: false, message, retriable: false, field: 'language' };
      }
      const speakers = current?.preparation.value() ?? null;
      if (speakers === null) {
        const { reason } = readinessNow();
        refused(reason);
        return { ok: false, unavailable: true, message: reason };
      }
      const loaded = await speakers.of(voice.accent);
      if (!loaded.ok) return { ok: false, unavailable: true, message: loaded.reason };
      spokeYet = true;
      return utterance({ model, speaker: loaded.speaker, voice, settings: chosen, input, activity, machine });
    },
    async dispose() {
      disposed = true;
      stopAgain();
      for (const watch of watches) watch.unsubscribe();
      current?.preparation.dispose();
      current?.abort.abort();
      activity.setReadiness(settings.model, null);
      await activity.dispose();
    },
  };
}
