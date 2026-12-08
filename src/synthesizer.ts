import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SpeechSynthesizerContext, SpeechSynthesizerImplementation, SpeechSynthesizerOpenInput, SpeechSynthesizerStream } from '../../application';
import { fetchAll, megabytes, present, type Remote } from './files.ts';
import { type Machine, messageOf } from './machine.ts';
import { pcmOf } from './pcm.ts';
import { Preparation, Serial } from './preparing.ts';
import { sentencesOf } from './sentences.ts';
import { type Sherpa, sherpaOnnx, type Tts } from './runtime.ts';
import { speakable } from './speakable.ts';
import { type Accent, english, VOICES, voiceFor } from './voices.ts';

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

async function wordsOf(lexicon: string): Promise<Set<string>> {
  const words = new Set<string>();
  for (const line of (await readFile(lexicon, 'utf8')).split('\n')) {
    const space = line.indexOf(' ');
    if (space > 0) words.add(line.slice(0, space).toLowerCase());
  }
  return words;
}

function utterance(speaker: Speaker, sid: number, input: SpeechSynthesizerOpenInput): SpeechSynthesizerStream {
  let held = '';
  let cancelled = false;
  const spoken: Promise<void>[] = [];

  const say = (text: string): void => {
    const words = speakable(text, speaker.known);
    if (!/[a-z]/i.test(words)) return;
    spoken.push(speaker.speaking.run(async () => {
      if (cancelled) return;
      let sent = 0;
      let publishing = Promise.resolve();
      const send = (samples: Float32Array): void => {
        publishing = publishing.then(async () => {
          if (cancelled) return;
          const taken = await input.publish({ audio: pcmOf(samples) });
          if (!taken.ok) cancelled = true;
        });
      };
      const made = await speaker.tts.generateAsync({
        text: words,
        sid,
        speed: 1,
        onProgress: ({ samples }) => {
          if (cancelled) return 0;
          sent += samples.length;
          send(samples.slice());
          return 1;
        },
      });
      if (!cancelled && made.samples.length > sent) send(made.samples.slice(sent));
      await publishing;
    }).catch((thrown: unknown) => {
      if (cancelled) return;
      cancelled = true;
      input.fail({ ok: false, message: `Kokoro could not speak: ${messageOf(thrown)}`, retriable: true });
    }));
  };
  const sayHeld = async (): Promise<void> => {
    const text = held;
    held = '';
    say(text);
    await Promise.all(spoken);
  };

  return {
    sampleRate: speaker.tts.sampleRate,
    async write(text) {
      held += text;
      const { sentences, rest } = sentencesOf(held);
      held = rest;
      for (const sentence of sentences) say(sentence);
    },
    flush: sayHeld,
    end: sayHeld,
    async cancel() {
      cancelled = true;
      held = '';
      await Promise.all(spoken);
    },
  };
}

// Kokoro on this worker: it installs sherpa-onnx in the application's own
// directory, downloads the model to the engine's, and loads it with the
// American lexicon, all from the moment it mounts; the British one loads
// the first time a British voice speaks.
export function kokoro(context: SpeechSynthesizerContext, machine: Machine, files: readonly Remote[] = KOKORO_FILES): SpeechSynthesizerImplementation {
  const models = context.directories.placed;
  const threads = Math.max(1, Math.min(4, machine.cores - 1));
  const speakers = new Map<Accent, Promise<Loaded>>();
  const speakerOf = (sherpa: Sherpa, accent: Accent): Promise<Loaded> => {
    const loading = speakers.get(accent);
    if (loading !== undefined) return loading;
    const lexicon = join(models, `lexicon-${accent}-en.txt`);
    const started = (async (): Promise<Loaded> => {
      try {
        const [tts, words] = await Promise.all([
          sherpa.OfflineTts.createAsync({
            model: { kokoro: { model: join(models, 'model.int8.onnx'), voices: join(models, 'voices.bin'), tokens: join(models, 'tokens.txt'), lexicon }, numThreads: threads, provider: 'cpu', debug: false },
            maxNumSentences: 1,
          }),
          wordsOf(lexicon),
        ]);
        return { ok: true, speaker: { tts, known: (word) => words.has(word), speaking: new Serial() } };
      } catch (thrown) {
        speakers.delete(accent);
        return { ok: false, reason: `Kokoro did not load: ${messageOf(thrown)}` };
      }
    })();
    speakers.set(accent, started);
    return started;
  };
  const preparation = new Preparation<Sherpa>(machine, 'Kokoro', async (report) => {
    const runtime = await sherpaOnnx(machine, context.directories.private, report);
    if (!runtime.ok) return runtime;
    if (!(await present(models, files))) {
      const fetched = await fetchAll(machine, files, models, (bytes, total) => report(`Downloading Kokoro to this worker: ${megabytes(bytes)} of ${megabytes(total)} MB.`));
      if (!fetched.ok) return fetched;
    }
    report('Loading Kokoro into memory.');
    const american = await speakerOf(runtime.sherpa, 'us');
    return american.ok ? { ok: true, value: runtime.sherpa } : american;
  });
  preparation.start();
  return {
    async probe() {
      return preparation.probe();
    },
    async voices() {
      return VOICES.map(({ id, title, languages }) => ({ id, title, languages }));
    },
    async open(input) {
      const voice = voiceFor(input.voice, input.language);
      if (voice === null) return { ok: false, message: `Kokoro has no voice ${input.voice}; its voices are ${VOICES.map(({ id }) => id).join(', ')}`, retriable: false, field: 'voice' };
      if (!english(input.language)) return { ok: false, message: `Kokoro speaks English alone here, not ${input.language}`, retriable: false, field: 'language' };
      const sherpa = preparation.value();
      if (sherpa === null) {
        const probed = preparation.probe();
        return { ok: false, unavailable: true, message: probed.ready ? 'Kokoro is not ready on this worker.' : probed.reason };
      }
      const loaded = await speakerOf(sherpa, voice.accent);
      if (!loaded.ok) return { ok: false, unavailable: true, message: loaded.reason };
      return utterance(loaded.speaker, voice.sid, input);
    },
    async dispose() {
      preparation.dispose();
      speakers.clear();
    },
  };
}
