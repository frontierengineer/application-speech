// Tries Kokoro for real on this machine, as a worker would run it:
// sherpa-onnx installed with npm, the model downloaded and checked, and each
// sentence given spoken into a WAV file in the directory, 24 kHz, 16-bit,
// one channel. It prints how soon each sentence's first audio came and how
// long it took to speak, and fails when one is not spoken.
//
//   node scripts/try.ts <directory> [options] [sentence ...]
//
//   --voice <id>     the settings' voice, spoken when the caller names none
//   --speed <n>      the settings' speed, from 0.5 to 2
//   --early          the first phrase cut early, as by default
//   --no-early       the first piece a whole sentence
//   --threads <n>    the threads Kokoro renders with; 0 chooses
//   --activity       prints what the engine recorded for the activity panel
//
// The directory keeps the runtime and the model, about 200 MB, so a second
// run downloads nothing. Transcription's own try script hears the files.

import { mkdirSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import type { SpeechSynthesizerStream, StoreChange } from '../../application';
import type { ActivityRecord } from '../src/activity.ts';
import { realMachine } from '../src/machine.ts';
import { SETTINGS_KEY, settingsOf } from '../src/settings.ts';
import { kokoro } from '../src/synthesizer.ts';

const SENTENCES = [
  'Good morning. The build finished, and every test passed on the first try.',
  'It costs $42.50 in 2026, says the Frontierengineer team.',
];
const given: string[] = [];
const options: Record<string, unknown> = {};
let printActivity = false;
const argv = process.argv.slice(2);
for (let index = 0; index < argv.length; index += 1) {
  const arg = argv[index] ?? '';
  if (arg === '--voice') options.voice = argv[++index] ?? '';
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
const [directory, ...asked] = given;
if (!directory) {
  console.error('usage: node scripts/try.ts <directory> [--voice <id>] [--speed <n>] [--early | --no-early] [--threads <n>] [--activity] [sentence ...]');
  process.exit(2);
}
const sentences = asked.length > 0 ? asked : SENTENCES;
for (const each of ['private', 'scratch', 'kokoro']) mkdirSync(join(directory, each), { recursive: true });

// The application's store, in memory, holding the settings asked for.
const values = new Map<string, unknown>([[SETTINGS_KEY, options]]);
const store = {
  getJson: async (key: string) => ({ ok: true, value: values.get(key) ?? null }),
  putJson: async ({ key, value }: { key: string; value: unknown }) => {
    values.set(key, value);
    return { ok: true, value: undefined };
  },
  watch: (_prefix: string, _handler: (change: StoreChange) => void) => ({ unsubscribe() {} }),
};

const say = (line: string): void => { console.log(`${new Date().toISOString().slice(11, 19)} ${line}`); };
const settings = settingsOf(options);
say(`settings: voice ${settings.voice === '' ? 'by language' : settings.voice}, speed ${settings.speed}, first phrase ${settings.firstPhraseEarly ? 'early' : 'whole'}, threads ${settings.threads === 0 ? 'automatic' : settings.threads}`);
const synthesizer = kokoro({ directories: { private: join(directory, 'private'), scratch: join(directory, 'scratch'), placed: join(directory, 'kokoro') }, store, currentWorker: { id: 'try', title: () => hostname(), isConnected: () => true } } as never, realMachine);

let last = '';
for (;;) {
  const probed = (await synthesizer.probe()) as { ready?: boolean; reason?: string };
  if (probed.ready === true) break;
  const reason = probed.reason ?? JSON.stringify(probed);
  if (reason !== last) say(`Kokoro: ${reason}`);
  if (/did not finish/.test(reason)) throw new Error(reason);
  last = reason;
  await new Promise((resolve) => { setTimeout(resolve, 1000); });
}
say('Kokoro is ready');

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
const firsts: number[] = [];
for (const [index, sentence] of sentences.entries()) {
  const pieces: Uint8Array[] = [];
  let firstAudio: number | null = null;
  const began = Date.now();
  const utterance = (await synthesizer.open({ voice: null, language: 'en-US', publish: async ({ audio }) => { firstAudio ??= Date.now(); pieces.push(audio); return { ok: true, value: undefined }; }, fail: (failure) => { throw new Error(failure.message); } })) as SpeechSynthesizerStream;
  const opened = Date.now();
  await utterance.write(sentence);
  await utterance.end();
  const spoken = Buffer.concat(pieces);
  const file = join(directory, `spoken-${index + 1}.wav`);
  writeFileSync(file, wav(spoken, 24000));
  const first = firstAudio === null ? null : firstAudio - opened;
  if (first !== null) firsts.push(first);
  say(`first audio after ${first ?? 'never'} ms, spoke ${(spoken.length / 2 / 24000).toFixed(2)} s in ${Date.now() - began} ms into ${file}: "${sentence}"`);
  if (spoken.length < 24000) {
    failed = true;
    say('  NOT SPOKEN: less than a second of audio');
  }
}
if (firsts.length > 0) say(`first audio: ${firsts.map((ms) => `${ms} ms`).join(', ')}`);
await synthesizer.dispose?.();
if (printActivity) {
  const record = values.get('activity/try') as ActivityRecord | undefined;
  const starts = new Map<string, number>();
  for (const event of record?.events ?? []) {
    if (event.stream !== '' && !starts.has(event.stream)) starts.set(event.stream, event.at);
    const when = event.stream === '' ? new Date(event.at).toISOString().slice(11, 23) : `+${((event.at - (starts.get(event.stream) ?? event.at)) / 1000).toFixed(3)} s`;
    console.log(`  ${when.padStart(12)}  ${`${event.stream} ${event.kind}`.trim().padEnd(18)}  ${event.detail}${event.ms === undefined ? '' : `  (${event.ms} ms)`}`);
  }
}
process.exit(failed ? 1 : 0);
