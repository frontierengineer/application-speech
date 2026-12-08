import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SpeechSynthesizerContext, SpeechSynthesizerImplementation, SpeechSynthesizerOpenInput, SpeechSynthesizerStream, Subscription } from '../../application';
import { Activity, ACTIVITY_PREFIX } from './activity.ts';
import { fetchAll, megabytes, present, type Remote } from './files.ts';
import { type Machine, messageOf } from './machine.ts';
import { pcmOf } from './pcm.ts';
import { Preparation, Serial } from './preparing.ts';
import { firstPhraseOf, sentencesOf } from './sentences.ts';
import { type Sherpa, sherpaOnnx, type Tts } from './runtime.ts';
import { DEFAULT_SETTINGS, type Settings, SETTINGS_KEY, settingsOf, threadsFor } from './settings.ts';
import { speakable } from './speakable.ts';
import { type Accent, english, type KokoroVoice, VOICES, voiceFor } from './voices.ts';

const KOKORO = 'https://huggingface.co/csukuangfj/kokoro-int8-multi-lang-v1_0/resolve/57adb37fc0e8d4bd430cfc1b8f8c2294945b9af2';

// Kokoro v1.0, quantized, with the American and British English lexicons it
// reads words through.
export const KOKORO_FILES: readonly Remote[] = [
  { name: 'model.int8.onnx', url: `${KOKORO}/model.int8.onnx`, bytes: 114202993, sha256: '75635ea3b85a32d00094dcdd61a258aba87c160f7c264c304a7b3ae9d734195e' },
  { name: 'voices.bin', url: `${KOKORO}/voices.bin`, bytes: 28200960, sha256: '1c5a5b983d3d50d8586d437a51f3faa2da7919ce76a013c081e65671a3447c29' },
  { name: 'tokens.txt', url: `${KOKORO}/tokens.txt`, bytes: 687, sha256: '6ebb6bb288f20f3ae8d004d3c2ca27697da27c037d75e81a60e2a6a663f95425' },
  { name: 'lexicon-us-en.txt', url: `${KOKORO}/lexicon-us-en.txt`, bytes: 5956885, sha256: '7daaab53a181be9885b853a8582bf1838186317e5dadacbcef9c426d6fa0da14' },
  { name: 'lexicon-gb-en.txt', url: `${KOKORO}/lexicon-gb-en.txt`, bytes: 6366635, sha256: 'c4cbb37316f62210dff52718a7afcaae24f50c032cc75ab47ae67b831d1049e7' },
];

// Kokoro loaded with one accent's lexicon, and the words that lexicon knows.
interface Speaker {
  tts: Tts;
  known: (word: string) => boolean;
  // Kokoro speaks one sentence at a time, for every utterance on this worker.
  speaking: Serial;
}

type Loaded = { ok: true; speaker: Speaker } | { ok: false; reason: string };

const ACCENTS: Record<Accent, string> = { us: 'American', gb: 'British' };
// How long opening an utterance, or getting ready, waits for the settings
// before it goes on with what it has.
const SETTINGS_WAIT_MS = 3000;

async function wordsOf(lexicon: string): Promise<Set<string>> {
  const words = new Set<string>();
  for (const line of (await readFile(lexicon, 'utf8')).split('\n')) {
    const space = line.indexOf(' ');
    if (space > 0) words.add(line.slice(0, space).toLowerCase());
  }
  return words;
}

const shortened = (text: string, longest = 60): string => (text.length <= longest ? text : `${text.slice(0, longest - 1)}…`);
const streamId = (): string => Math.random().toString(36).slice(2, 7).padEnd(5, '0');

const describeSettings = (settings: Settings, threads: number): string =>
  `voice ${settings.voice === '' ? 'by language' : settings.voice}, speed ${settings.speed}, first phrase ${settings.firstPhraseEarly ? 'early' : 'whole'}, ${threads} threads${settings.threads === 0 ? ' (automatic)' : ''}`;

interface Spoken {
  speaker: Speaker;
  voice: KokoroVoice;
  settings: Settings;
  input: SpeechSynthesizerOpenInput;
  activity: Activity;
  machine: Machine;
}

function utterance({ speaker, voice, settings, input, activity, machine }: Spoken): SpeechSynthesizerStream {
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
  note('opened', `${voice.title} (${voice.id}), speed ${settings.speed}, first phrase ${settings.firstPhraseEarly ? 'early' : 'whole'}`);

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
// directory, downloads the model to the engine's, and loads it with the
// American lexicon, all from the moment it mounts; the British one loads
// the first time a British voice speaks. It speaks with the settings in the
// store, following them as they change, and records what it does in the
// store for the Speech activity panel.
export function kokoro(context: SpeechSynthesizerContext, machine: Machine, files: readonly Remote[] = KOKORO_FILES): SpeechSynthesizerImplementation {
  const models = context.directories.placed;
  const activity = new Activity(context.store, machine, context.currentWorker);
  let settings: Settings = DEFAULT_SETTINGS;
  let threads = threadsFor(settings, machine.cores);
  let spokeYet = false;
  const speakers = new Map<Accent, Promise<Loaded>>();
  const speakerOf = (sherpa: Sherpa, accent: Accent): Promise<Loaded> => {
    const loading = speakers.get(accent);
    if (loading !== undefined) return loading;
    const lexicon = join(models, `lexicon-${accent}-en.txt`);
    const using = threads;
    const began = machine.now();
    activity.record('', 'loading', `Kokoro with the ${ACCENTS[accent]} lexicon, on ${using} threads`);
    let started: Promise<Loaded> | undefined;
    started = (async (): Promise<Loaded> => {
      try {
        const [tts, words] = await Promise.all([
          sherpa.OfflineTts.createAsync({
            model: { kokoro: { model: join(models, 'model.int8.onnx'), voices: join(models, 'voices.bin'), tokens: join(models, 'tokens.txt'), lexicon }, numThreads: using, provider: 'cpu', debug: false },
            maxNumSentences: 1,
          }),
          wordsOf(lexicon),
        ]);
        activity.record('', 'ready', `Kokoro loaded with the ${ACCENTS[accent]} lexicon, on ${using} threads`, { ms: machine.now() - began });
        return { ok: true, speaker: { tts, known: (word) => words.has(word), speaking: new Serial() } };
      } catch (thrown) {
        if (speakers.get(accent) === started) speakers.delete(accent);
        const reason = `Kokoro did not load: ${messageOf(thrown)}`;
        activity.record('', 'failed', reason, { ms: machine.now() - began });
        return { ok: false, reason };
      }
    })();
    speakers.set(accent, started);
    return started;
  };

  const preparation = new Preparation<Sherpa>(machine, 'Kokoro', async (report) => {
    const began = machine.now();
    const tell = (reason: string): void => {
      report(reason);
      activity.record('', 'preparing', reason);
    };
    tell('Getting Kokoro ready on this worker.');
    const failed = (reason: string): { ok: false; reason: string } => {
      activity.record('', 'failed', reason, { ms: machine.now() - began });
      return { ok: false, reason };
    };
    try {
      const runtime = await sherpaOnnx(machine, context.directories.private, tell);
      if (!runtime.ok) return failed(runtime.reason);
      if (!(await present(models, files))) {
        const fetched = await fetchAll(machine, files, models, (bytes, total) => {
          report(`Downloading Kokoro to this worker: ${megabytes(bytes)} of ${megabytes(total)} MB.`);
          activity.progress('', 'downloading', `${megabytes(bytes)} of ${megabytes(total)} MB`);
        });
        if (!fetched.ok) return failed(fetched.reason);
      }
      await within(machine, settled, SETTINGS_WAIT_MS);
      report('Loading Kokoro into memory.');
      const american = await speakerOf(runtime.sherpa, 'us');
      if (!american.ok) return american;
      warm(runtime.sherpa);
      return { ok: true, value: runtime.sherpa };
    } catch (thrown) {
      return failed(messageOf(thrown));
    }
  });

  // A British voice set as the voice loads the British lexicon at once,
  // rather than when it first speaks.
  const warm = (sherpa: Sherpa): void => {
    const accent = VOICES.find((voice) => voice.id === settings.voice)?.accent;
    if (accent !== undefined && !speakers.has(accent)) void speakerOf(sherpa, accent);
  };
  const apply = (next: Settings): void => {
    const nextThreads = threadsFor(next, machine.cores);
    if (JSON.stringify(next) === JSON.stringify(settings) && nextThreads === threads) return;
    settings = next;
    if (!spokeYet) activity.setVoice(next.voice);
    activity.record('', 'settings', describeSettings(next, nextThreads));
    const sherpa = preparation.value();
    if (nextThreads !== threads) {
      threads = nextThreads;
      const loaded = [...speakers.keys()];
      speakers.clear();
      if (sherpa !== null) for (const accent of loaded) void speakerOf(sherpa, accent);
    }
    if (sherpa !== null) warm(sherpa);
  };
  const readSettings = async (): Promise<void> => {
    try {
      const read = await context.store.getJson(SETTINGS_KEY);
      if (read.ok) apply(settingsOf(read.value));
      else activity.record('', 'error', `The settings could not be read: ${read.message}`);
    } catch (thrown) {
      activity.record('', 'error', `The settings could not be read: ${messageOf(thrown)}`);
    }
  };
  activity.setVoice(settings.voice);
  const settled = readSettings();
  const watches = [
    quietly(() => context.store.watch('settings/', (change) => {
      if (change.key === SETTINGS_KEY) void readSettings();
    })),
    quietly(() => context.store.watch(ACTIVITY_PREFIX, (change) => {
      if (change.key === activity.key && change.kind === 'deleted') activity.clear();
    })),
  ];
  preparation.start();

  return {
    async probe() {
      return preparation.probe();
    },
    async voices() {
      return VOICES.map(({ id, title, languages }) => ({ id, title, languages }));
    },
    async open(input) {
      await within(machine, settled, SETTINGS_WAIT_MS);
      const chosen = settings;
      const refused = (message: string): void => void activity.record('', 'error', message);
      const voice = voiceFor(input.voice, input.language, chosen.voice);
      if (voice === null) {
        const message = `Kokoro has no voice ${input.voice}; its voices are ${VOICES.map(({ id }) => id).join(', ')}`;
        refused(message);
        return { ok: false, message, retriable: false, field: 'voice' };
      }
      if (!english(input.language)) {
        const message = `Kokoro speaks English alone here, not ${input.language}`;
        refused(message);
        return { ok: false, message, retriable: false, field: 'language' };
      }
      const sherpa = preparation.value();
      if (sherpa === null) {
        const probed = preparation.probe();
        const message = probed.ready ? 'Kokoro is not ready on this worker.' : probed.reason;
        refused(message);
        return { ok: false, unavailable: true, message };
      }
      const loaded = await speakerOf(sherpa, voice.accent);
      if (!loaded.ok) return { ok: false, unavailable: true, message: loaded.reason };
      spokeYet = true;
      return utterance({ speaker: loaded.speaker, voice, settings: chosen, input, activity, machine });
    },
    async dispose() {
      for (const watch of watches) watch.unsubscribe();
      preparation.dispose();
      speakers.clear();
      await activity.dispose();
    },
  };
}
