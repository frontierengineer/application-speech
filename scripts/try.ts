// Tries Kokoro for real on this machine, as a worker would run it:
// sherpa-onnx installed with npm, the model downloaded and checked, and each
// sentence given spoken into a WAV file in the directory, 24 kHz, 16-bit,
// one channel. It prints how long each took to speak, and fails when one
// is not spoken.
//
//   node scripts/try.ts <directory> [sentence ...]
//
// The directory keeps the runtime and the model, about 200 MB, so a second
// run downloads nothing. Transcription's own try script hears the files.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SpeechSynthesizerStream } from '../../application';
import { realMachine } from '../src/machine.ts';
import { kokoro } from '../src/synthesizer.ts';

const SENTENCES = [
  'Good morning. The build finished, and every test passed on the first try.',
  'It costs $42.50 in 2026, says the Frontierengineer team.',
];
const [directory, ...given] = process.argv.slice(2);
if (!directory) {
  console.error('usage: node scripts/try.ts <directory> [sentence ...]');
  process.exit(2);
}
const sentences = given.length > 0 ? given : SENTENCES;
for (const each of ['private', 'scratch', 'kokoro']) mkdirSync(join(directory, each), { recursive: true });

const say = (line: string): void => { console.log(`${new Date().toISOString().slice(11, 19)} ${line}`); };
const synthesizer = kokoro({ directories: { private: join(directory, 'private'), scratch: join(directory, 'scratch'), placed: join(directory, 'kokoro') } } as never, realMachine);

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
for (const [index, sentence] of sentences.entries()) {
  const pieces: Uint8Array[] = [];
  const began = Date.now();
  const utterance = (await synthesizer.open({ voice: null, language: 'en-US', publish: async ({ audio }) => { pieces.push(audio); return { ok: true, value: undefined }; }, fail: (failure) => { throw new Error(failure.message); } })) as SpeechSynthesizerStream;
  await utterance.write(sentence);
  await utterance.end();
  const spoken = Buffer.concat(pieces);
  const file = join(directory, `spoken-${index + 1}.wav`);
  writeFileSync(file, wav(spoken, 24000));
  say(`spoke ${(spoken.length / 2 / 24000).toFixed(2)} s in ${Date.now() - began} ms into ${file}: "${sentence}"`);
  if (spoken.length < 24000) {
    failed = true;
    say('  NOT SPOKEN: less than a second of audio');
  }
}
await synthesizer.dispose?.();
process.exit(failed ? 1 : 0);
