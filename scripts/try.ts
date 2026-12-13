// Tries Kokoro for real on this machine, as a worker would run it:
// sherpa-onnx installed with npm, the model downloaded and checked, and each
// sentence given spoken into a WAV file in the directory, 24 kHz, 16-bit,
// one channel. It prints how soon each sentence's first audio came and how
// long it took to speak, then each model's size, load time, first audio and
// real-time factor, and fails when a sentence is not spoken.
//
//   node scripts/try.ts <directory> [options] [sentence ...]
//
//   --model <id>     a model of src/models.ts, Kokoro v1.0 unless given; given
//                    more than once, each is switched to in turn, as a person
//                    changing the setting would
//   --voice <id>     the settings' voice, spoken when the caller names none
//   --speed <n>      the settings' speed, from 0.5 to 2
//   --early          the first phrase cut early, as by default
//   --no-early       the first piece a whole sentence
//   --threads <n>    the threads Kokoro renders with; 0 chooses
//   --activity       prints what the engine recorded for the activity panel
//
// The directory keeps the runtime and the last model tried, so a second run
// with it downloads nothing; another model's files are removed once the one
// tried is ready. Transcription's own try script hears the files.

import { mkdirSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import type { SpeechSynthesizerStream, StoreChange } from '../../application';
import type { ActivityRecord } from '../src/activity.ts';
import { realMachine } from '../src/machine.ts';
import { bytesOf, DEFAULT_MODEL, MODELS, modelOf } from '../src/models.ts';
import { SETTINGS_KEY, settingsOf } from '../src/settings.ts';
import { kokoro } from '../src/synthesizer.ts';
import { megabytes } from '../src/text.ts';

const SENTENCES = [
  'Good morning. The build finished, and every test passed on the first try.',
  'It costs $42.50 in 2026, says the Frontierengineer team.',
];
const given: string[] = [];
const options: Record<string, unknown> = {};
const models: string[] = [];
let printActivity = false;
const argv = process.argv.slice(2);
for (let index = 0; index < argv.length; index += 1) {
  const arg = argv[index] ?? '';
  if (arg === '--model') models.push(argv[++index] ?? '');
  else if (arg === '--voice') options.voice = argv[++index] ?? '';
  else if (arg === '--speed') options.speed = Number(argv[++index]);
  else if (arg === '--threads') options.threads = Number(argv[++index]);
  else if (arg === '--early') options.firstPhraseEarly = true;
  else if (arg === '--no-early') options.firstPhraseEarly = false;
  else if (arg === '--activity') printActivity = true;
  else if (arg.startsWith('--')) {
    console.error(`unknown option ${arg}`);
    process.exit(2);
  } else given.push(arg);
}
if (models.length === 0) models.push(DEFAULT_MODEL);
const [directory, ...asked] = given;
if (!directory || !models.every((id) => MODELS.some((model) => model.id === id))) {
  console.error(`models: ${MODELS.map(({ id }) => id).join(', ')}`);
  console.error('usage: node scripts/try.ts <directory> [--model <id>] ... [--voice <id>] [--speed <n>] [--early | --no-early] [--threads <n>] [--activity] [sentence ...]');
  process.exit(2);
}
const sentences = asked.length > 0 ? asked : SENTENCES;
for (const each of ['private', 'scratch', 'kokoro']) mkdirSync(join(directory, each), { recursive: true });

// The application's store, in memory, holding the settings asked for, each
// change told to whoever watches it.
const values = new Map<string, unknown>([[SETTINGS_KEY, { ...options, model: models[0] }]]);
const watchers = new Set<{ prefix: string; handler: (change: StoreChange) => void }>();
const store = {
  getJson: async (key: string) => ({ ok: true, value: values.get(key) ?? null }),
  putJson: async ({ key, value }: { key: string; value: unknown }) => {
    values.set(key, value);
    for (const each of watchers) if (key.startsWith(each.prefix)) queueMicrotask(() => each.handler({ key, kind: 'written' }));
    return { ok: true, value: undefined };
  },
  watch: (prefix: string, handler: (change: StoreChange) => void) => {
    const each = { prefix, handler };
    watchers.add(each);
    return { unsubscribe: () => void watchers.delete(each) };
  },
};

const say = (line: string): void => { console.log(`${new Date().toISOString().slice(11, 19)} ${line}`); };
const recorded = (): ActivityRecord | undefined => values.get('activity/try') as ActivityRecord | undefined;
const synthesizer = kokoro({ directories: { private: join(directory, 'private'), scratch: join(directory, 'scratch'), placed: join(directory, 'kokoro') }, store, currentWorker: { id: 'try', title: () => hostname(), isConnected: () => true } } as never, realMachine);

// Waits until the model is ready, saying each step, a download once.
async function readied(id: string): Promise<void> {
  let last = '';
  for (;;) {
    const readiness = recorded()?.model === id ? recorded()?.readiness : null;
    if (readiness?.ready === true) return;
    const reason = readiness?.reason ?? '';
    const step = reason.split(':')[0] ?? '';
    if (step !== last) say(`Kokoro: ${reason}`);
    if (/did not finish/.test(reason)) throw new Error(reason);
    last = step;
    await new Promise((resolve) => { setTimeout(resolve, 200); });
  }
}

const wav = (pcm: Buffer, rate: number): Buffer => {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
};

let failed = false;
const table: string[] = [];
for (const [turn, id] of models.entries()) {
  const model = modelOf(id);
  const from = Date.now();
  if (turn > 0) await store.putJson({ key: SETTINGS_KEY, value: { ...options, model: id } });
  const settings = settingsOf({ ...options, model: id });
  say(`settings: model ${model.title}, voice ${settings.voice === '' ? 'by language' : settings.voice}, speed ${settings.speed}, first phrase ${settings.firstPhraseEarly ? 'early' : 'whole'}, threads ${settings.threads === 0 ? 'automatic' : settings.threads}`);
  await readied(id);
  const loaded = recorded()?.events.filter((event) => event.kind === 'ready' && event.at >= from).at(-1);
  say(`${loaded?.detail ?? `${model.title} is ready`}, in ${loaded?.ms ?? '?'} ms; this process holds ${megabytes(process.memoryUsage().rss)} MB`);
  const firsts: number[] = [];
  let renderMs = 0;
  let audioMs = 0;
  for (const [index, sentence] of sentences.entries()) {
    const pieces: Uint8Array[] = [];
    let firstAudio: number | null = null;
    const opened = await synthesizer.open({ voice: null, language: 'en-US', publish: async ({ audio }) => { firstAudio ??= Date.now(); pieces.push(audio); return { ok: true, value: undefined }; }, fail: (failure) => { throw new Error(failure.message); } });
    if (!('write' in opened)) throw new Error(`no utterance opened: ${JSON.stringify(opened)}`);
    const utterance: SpeechSynthesizerStream = opened;
    const began = Date.now();
    await utterance.write(sentence);
    await utterance.end();
    const spoken = Buffer.concat(pieces);
    const file = join(directory, `${id}-${index + 1}.wav`);
    writeFileSync(file, wav(spoken, utterance.sampleRate));
    const first = firstAudio === null ? null : firstAudio - began;
    if (first !== null) firsts.push(first);
    renderMs += Date.now() - began;
    audioMs += (spoken.length / 2 / utterance.sampleRate) * 1000;
    say(`first audio after ${first ?? 'never'} ms, spoke ${(spoken.length / 2 / utterance.sampleRate).toFixed(2)} s in ${Date.now() - began} ms into ${file}: "${sentence}"`);
    if (spoken.length < utterance.sampleRate) {
      failed = true;
      say('  NOT SPOKEN: less than half a second of audio');
    }
  }
  table.push(`| ${model.title} | ${megabytes(model.files[0]?.bytes ?? 0)} MB | ${megabytes(bytesOf(model.files))} MB | ${loaded?.ms ?? '?'} ms | ${firsts.map((ms) => `${ms} ms`).join(', ')} | ${audioMs > 0 ? (renderMs / audioMs).toFixed(2) : 'none'} |`);
}
console.log('\n| Model | Weights | All its files | Load | First audio | Real-time factor |\n| --- | --- | --- | --- | --- | --- |');
for (const row of table) console.log(row);
await synthesizer.dispose?.();
if (printActivity) {
  const record = recorded();
  const starts = new Map<string, number>();
  for (const event of record?.events ?? []) {
    if (event.stream !== '' && !starts.has(event.stream)) starts.set(event.stream, event.at);
    const when = event.stream === '' ? new Date(event.at).toISOString().slice(11, 23) : `+${((event.at - (starts.get(event.stream) ?? event.at)) / 1000).toFixed(3)} s`;
    console.log(`  ${when.padStart(12)}  ${`${event.stream} ${event.kind}`.trim().padEnd(18)}  ${event.detail}${event.ms === undefined ? '' : `  (${event.ms} ms)`}`);
  }
}
process.exit(failed ? 1 : 0);
