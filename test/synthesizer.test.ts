import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import type { SpeechSynthesizerImplementation, SpeechSynthesizerStream } from '../../application';
import { kokoro } from '../src/synthesizer.ts';
import { contextOf, eventually, harness, type Harness, remoteOf } from './harness.ts';

const LEXICON = ['hello h ə l ˈ O', 'there ð ˈ ɛ ɹ', 'how h ˈ W', 'are ˈ ɑ ɹ', 'you j u', 'it ɪ t', 'costs k ˈ ɔ s t s', 'five f ˈ I v', 'dollars d ˈ ɑ l ə ɹ z', 'one w ʌ n', 'two t u', 'three θ ɹ i'].join('\n');
const FILES = [
  remoteOf('model.int8.onnx', 'model'),
  remoteOf('voices.bin', 'voices'),
  remoteOf('tokens.txt', 'tokens'),
  remoteOf('lexicon-us-en.txt', LEXICON),
  remoteOf('lexicon-gb-en.txt', LEXICON),
];

async function ready(h: Harness): Promise<SpeechSynthesizerImplementation> {
  for (const { remote, bytes } of FILES) h.served.set(remote.url, bytes);
  const engine = kokoro(contextOf(h), h.machine, FILES.map(({ remote }) => remote));
  let probed = await engine.probe();
  for (const deadline = Date.now() + 3000; !('ready' in probed && probed.ready); probed = await engine.probe()) {
    assert.ok(Date.now() < deadline, `Kokoro never became ready: ${JSON.stringify(probed)}`);
    await new Promise((resolve) => { setTimeout(resolve, 5); });
  }
  return engine;
}

async function opened(engine: SpeechSynthesizerImplementation, audio: Uint8Array[], voice: string | null = null, language = 'en-US'): Promise<SpeechSynthesizerStream> {
  const stream = await engine.open({ voice, language, publish: async ({ audio: piece }) => { audio.push(piece); return { ok: true, value: undefined }; }, fail: (failure) => { throw new Error(`failed: ${failure.message}`); } });
  assert.ok('write' in stream, `expected a stream, got ${JSON.stringify(stream)}`);
  return stream;
}

const bytesOf = (audio: Uint8Array[]): number => audio.reduce((sum, piece) => sum + piece.length, 0);

test('Kokoro offers its 28 English voices, Heart first, each with its accent', async () => {
  const engine = await ready(harness());
  const voices = await engine.voices();
  assert.ok(Array.isArray(voices));
  assert.equal(voices.length, 28);
  assert.deepEqual(voices[0], { id: 'af_heart', title: 'Heart', languages: ['en-US'] });
  assert.deepEqual(voices.find((voice) => voice.id === 'bm_george'), { id: 'bm_george', title: 'George', languages: ['en-GB'] });
});

test('each whole sentence is spoken as it is written, in words the lexicon knows, and end speaks the rest and answers once it is all published', async () => {
  const h = harness();
  const audio: Uint8Array[] = [];
  const stream = await opened(await ready(h), audio);
  assert.equal(stream.sampleRate, 24000);
  assert.equal(await stream.write('Hello there. How are'), undefined);
  await eventually('the first sentence spoken', () => h.sherpa.spoken.length === 1);
  assert.deepEqual(h.sherpa.spoken, ['Hello there.']);
  await stream.write(' you? It costs $5');
  assert.equal(await stream.end(), undefined);
  assert.deepEqual(h.sherpa.spoken, ['Hello there.', 'How are you?', 'It costs five dollars']);
  assert.equal(bytesOf(audio), h.sherpa.spoken.reduce((sum, text) => sum + text.length * 24 * 2, 0));
  const config = h.sherpa.ttsConfigs[0] as { model: { kokoro: { model: string; lexicon: string } } };
  assert.equal(config.model.kokoro.model, join(h.directories.placed, 'model.int8.onnx'));
  assert.equal(config.model.kokoro.lexicon, join(h.directories.placed, 'lexicon-us-en.txt'));
});

test('a British voice speaks through the British lexicon, loaded the first time it is asked for, and Emma speaks British English by default', async () => {
  const h = harness();
  const engine = await ready(h);
  const audio: Uint8Array[] = [];
  const stream = await opened(engine, audio, null, 'en-GB');
  await stream.write('One two three.');
  await stream.end();
  assert.equal(h.sherpa.ttsConfigs.length, 2);
  assert.equal((h.sherpa.ttsConfigs[1] as { model: { kokoro: { lexicon: string } } }).model.kokoro.lexicon, join(h.directories.placed, 'lexicon-gb-en.txt'));
  assert.ok(bytesOf(audio) > 0);
  await opened(engine, [], 'bm_george');
  assert.equal(h.sherpa.ttsConfigs.length, 2);
});

test('cancel stops at once: the sentences still waiting are not spoken', async () => {
  const h = harness();
  const audio: Uint8Array[] = [];
  const stream = await opened(await ready(h), audio);
  await stream.write('One. Two. Three. Hello. There. ');
  assert.equal(await stream.cancel(), undefined);
  const spoken = h.sherpa.spoken.length;
  assert.ok(spoken <= 1, `${spoken} sentences were spoken`);
  await new Promise((resolve) => { setTimeout(resolve, 50); });
  assert.equal(h.sherpa.spoken.length, spoken);
});

test('an unknown voice and another language are refused, naming the field, and until Kokoro is ready it answers Unavailable saying why', async () => {
  const engine = await ready(harness());
  const publish = async () => ({ ok: true as const, value: undefined });
  const refused = await engine.open({ voice: 'zf_xiaobei', language: 'en-US', publish, fail: () => undefined });
  assert.equal('field' in refused ? refused.field : '', 'voice');
  assert.deepEqual(await engine.open({ voice: null, language: 'de-DE', publish, fail: () => undefined }), { ok: false, message: 'Kokoro speaks English alone here, not de-DE', retriable: false, field: 'language' });

  const offline = harness();
  const waiting = kokoro(contextOf(offline), offline.machine, FILES.map(({ remote }) => remote));
  await eventually('the download is tried', () => offline.fetched.length > 0);
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  const reason = 'Getting Kokoro ready on this worker did not finish: models.test answered 404 for model.int8.onnx. It is tried again in 1 min.';
  assert.deepEqual(await waiting.probe(), { ready: false, reason });
  assert.deepEqual(await waiting.open({ voice: null, language: 'en', publish, fail: () => undefined }), { ok: false, unavailable: true, message: reason });
  await waiting.dispose?.();
});
