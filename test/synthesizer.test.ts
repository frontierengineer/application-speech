import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SpeechSynthesizerImplementation, SpeechSynthesizerStream } from '../../application';
import type { ActivityRecord } from '../src/activity.ts';
import type { Remote } from '../src/files.ts';
import type { Model } from '../src/models.ts';
import { kokoro } from '../src/synthesizer.ts';
import { V1_0, V1_1, type Voices } from '../src/voices.ts';
import { contextOf, eventually, harness, type Harness, remoteOf } from './harness.ts';

const LEXICON = ['hello h ə l ˈ O', 'there ð ˈ ɛ ɹ', 'how h ˈ W', 'are ˈ ɑ ɹ', 'you j u', 'it ɪ t', 'costs k ˈ ɔ s t s', 'five f ˈ I v', 'dollars d ˈ ɑ l ə ɹ z', 'one w ʌ n', 'two t u', 'three θ ɹ i'].join('\n');
// The three models, each served whole from a path of its own: the two of v1.0
// differ in their weights alone, and v1.1 shares their lexicons.
const served: { remote: Remote; bytes: Uint8Array }[] = [];
const modelOf = (id: string, title: string, weights: string, voices: Voices, tokens: string): Model => {
  const files = [
    remoteOf(weights, `${id} weights`, `https://models.test/${id}`),
    remoteOf('voices.bin', `${tokens} voices`, `https://models.test/${id}`),
    remoteOf('tokens.txt', tokens, `https://models.test/${id}`),
    remoteOf('lexicon-us-en.txt', LEXICON, `https://models.test/${id}`),
    remoteOf('lexicon-gb-en.txt', `${LEXICON}\n`, `https://models.test/${id}`),
  ];
  served.push(...files);
  return { id, title, about: '', license: 'Apache 2.0', weights, files: files.map(({ remote }) => remote), voices };
};
const FULL = modelOf('kokoro-v1.0', 'Full', 'model.onnx', V1_0, 'v1.0');
const INT8 = modelOf('kokoro-v1.0-int8', 'Int8', 'model.int8.onnx', V1_0, 'v1.0');
const LATER = modelOf('kokoro-v1.1-zh', 'Later', 'model.onnx', V1_1, 'v1.1');
const HERE = [FULL, INT8, LATER];

const placed = (h: Harness, model: Model, name: string): string => join(h.directories.placed, model.id, name);
const activityOf = (h: Harness): ActivityRecord | undefined => h.store.values.get('activity/worker-1') as ActivityRecord | undefined;
const configOf = (config: object | undefined) => (config as { model: { numThreads: number; kokoro: { model: string; voices: string; tokens: string; lexicon: string } } }).model;
const save = (h: Harness, value: Record<string, unknown>) => h.store.putJson({ key: 'settings/speech', value });

async function readied(engine: SpeechSynthesizerImplementation): Promise<void> {
  let probed = await engine.probe();
  for (const deadline = Date.now() + 3000; !('ready' in probed && probed.ready); probed = await engine.probe()) {
    assert.ok(Date.now() < deadline, `Kokoro never became ready: ${JSON.stringify(probed)}`);
    await new Promise((resolve) => { setTimeout(resolve, 5); });
  }
}

async function ready(h: Harness): Promise<SpeechSynthesizerImplementation> {
  for (const { remote, bytes } of served) h.served.set(remote.url, bytes);
  const engine = kokoro(contextOf(h), h.machine, HERE);
  await readied(engine);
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
  assert.deepEqual(configOf(h.sherpa.ttsConfigs[0]).kokoro, { model: placed(h, FULL, 'model.onnx'), voices: placed(h, FULL, 'voices.bin'), tokens: placed(h, FULL, 'tokens.txt'), lexicon: placed(h, FULL, 'lexicon-us-en.txt') });
});

test('a British voice speaks through the British lexicon, loaded the first time it is asked for, and with the voice set to choose by language Emma speaks British English', async () => {
  const h = harness();
  const engine = await ready(h);
  await opened(engine, [], null, 'en-GB');
  assert.equal(h.sherpa.ttsConfigs.length, 1, 'Heart, the default voice, speaks British English through the American lexicon');
  await h.store.putJson({ key: 'settings/speech', value: { voice: '' } });
  await eventually('the settings followed', () => h.store.writes.some((write) => write.key === 'activity/worker-1' && JSON.stringify(write.value).includes('voice by language')));
  const audio: Uint8Array[] = [];
  const stream = await opened(engine, audio, null, 'en-GB');
  await stream.write('One two three.');
  await stream.end();
  assert.equal(h.sherpa.ttsConfigs.length, 2);
  assert.equal(configOf(h.sherpa.ttsConfigs[1]).kokoro.lexicon, placed(h, FULL, 'lexicon-gb-en.txt'));
  assert.equal(h.sherpa.requests.at(-1)?.sid, 21);
  assert.ok(bytesOf(audio) > 0);
  await opened(engine, [], 'bm_george');
  assert.equal(h.sherpa.ttsConfigs.length, 2);
});

test('the settings in the store are read at mount: the voice, the speed and the threads Kokoro loads with, and a voice the caller names still wins', async () => {
  const h = harness();
  await h.store.putJson({ key: 'settings/speech', value: { voice: 'am_adam', speed: 1.26, firstPhraseEarly: false, threads: 2 } });
  const engine = await ready(h);
  assert.equal(configOf(h.sherpa.ttsConfigs[0]).numThreads, 2);
  const stream = await opened(engine, []);
  await stream.write('Hello there, how are you?');
  await stream.end();
  assert.deepEqual(h.sherpa.requests, [{ text: 'Hello there, how are you?', sid: 11, speed: 1.26 }]);
  const named = await opened(engine, [], 'af_bella');
  await named.write('Hello there.');
  await named.end();
  assert.equal(h.sherpa.requests.at(-1)?.sid, 2);
});

test('a change to the settings applies to the next utterance, and a change of threads loads Kokoro again with them', async () => {
  const h = harness();
  const engine = await ready(h);
  const before = await opened(engine, []);
  await h.store.putJson({ key: 'settings/speech', value: { voice: 'bf_alice', speed: 0.8, firstPhraseEarly: true, threads: 3 } });
  await eventually('Kokoro loaded again on 3 threads', () => h.sherpa.ttsConfigs.some((config) => configOf(config).numThreads === 3));
  await before.write('Hello there.');
  await before.end();
  assert.deepEqual(h.sherpa.requests.at(-1), { text: 'Hello there.', sid: 3, speed: 1 });
  const after = await opened(engine, []);
  await after.write('Hello there.');
  await after.end();
  assert.deepEqual(h.sherpa.requests.at(-1), { text: 'Hello there.', sid: 20, speed: 0.8 });
});

test('with the first phrase early, the first piece is cut at its first comma and the rest are whole sentences; without, the first is whole too', async () => {
  const text = 'Hello there you, it costs five dollars, one two three. How are you, there? ';
  const early = harness();
  const one = await opened(await ready(early), []);
  await one.write(text);
  await one.end();
  assert.deepEqual(early.sherpa.spoken, ['Hello there you,', 'it costs five dollars, one two three.', 'How are you, there?']);

  const whole = harness();
  await whole.store.putJson({ key: 'settings/speech', value: { firstPhraseEarly: false } });
  const two = await opened(await ready(whole), []);
  await two.write(text);
  await two.end();
  assert.deepEqual(whole.sherpa.spoken, ['Hello there you, it costs five dollars, one two three.', 'How are you, there?']);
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
  const waiting = kokoro(contextOf(offline), offline.machine, HERE);
  await eventually('the download is tried', () => offline.fetched.length > 0);
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  const reason = 'Getting Full ready on this worker did not finish: models.test answered 404 for model.onnx. It is tried again in 1 min.';
  assert.deepEqual(await waiting.probe(), { ready: false, reason });
  assert.deepEqual(await waiting.open({ voice: null, language: 'en', publish, fail: () => undefined }), { ok: false, unavailable: true, message: reason });
  await waiting.dispose?.();
});

test('what Kokoro does is recorded with its timings and written to the store for its worker, and clearing that key forgets it', async () => {
  const h = harness();
  const engine = await ready(h);
  h.sherpa.renderMs = 40;
  const stream = await opened(engine, []);
  await stream.write('Hello ');
  await stream.write('there. How are you? ');
  await stream.write('It costs five dollars.');
  await stream.end();
  await engine.dispose?.();
  const record = h.store.values.get('activity/worker-1') as ActivityRecord;
  assert.equal(record.workerId, 'worker-1');
  assert.equal(record.workerName, 'Test worker');
  assert.equal(record.voice, 'af_heart');
  const engineWide = record.events.filter((event) => event.stream === '').map((event) => event.kind);
  assert.deepEqual(engineWide, ['preparing', 'downloading', 'loading', 'ready']);
  assert.match(record.events[1]?.detail ?? '', /^Full: 0 of 0 MB$/);
  assert.equal(record.model, 'kokoro-v1.0');
  assert.equal(record.readiness, null, 'taken off its worker, it is neither ready nor getting so');
  const spoken = record.events.filter((event) => event.stream !== '');
  assert.match(spoken[0]?.stream ?? '', /^[a-z0-9]{5}$/);
  assert.ok(spoken.every((event) => event.stream === spoken[0]?.stream));
  const kinds = spoken.map((event) => event.kind);
  assert.deepEqual(kinds.slice(0, 2), ['opened', 'text']);
  assert.equal(spoken[0]?.detail, 'Heart (af_heart), Full, speed 1, first phrase early');
  assert.equal(spoken[1]?.detail, '26 chars in 2 writes');
  assert.equal(kinds.filter((kind) => kind === 'queued').length, 3);
  assert.equal(kinds.filter((kind) => kind === 'rendered').length, 3);
  assert.equal(kinds.at(-1), 'ended');
  assert.equal(kinds.filter((kind) => kind === 'end').length, 1);
  const first = spoken.find((event) => event.kind === 'first-audio');
  assert.ok(first !== undefined && first.ms !== undefined && first.ms >= 40, JSON.stringify(first));
  assert.equal(first.detail, `first audio after ${first.ms} ms`);
  const rendered = spoken.find((event) => event.kind === 'rendered');
  assert.match(rendered?.detail ?? '', /^piece 1: 0\.01 s of audio, real-time factor \d+\.\d\d$/);
  assert.equal(rendered?.audioMs, 12);
  const published = spoken.filter((event) => event.kind === 'published');
  assert.deepEqual(published.map((event) => event.audioMs), [6, 6, 6, 6, 11, 11]);
  assert.ok(kinds.includes('underrun'), 'each piece took longer to render than the audio before it lasted');
  assert.match(spoken.at(-1)?.detail ?? '', /^3 pieces, 0\.05 s of audio$/);

  await h.store.delete('activity/worker-1');
  const again = harness();
  const other = await ready(again);
  await again.store.delete('activity/worker-1');
  await new Promise((resolve) => { setTimeout(resolve, 300); });
  assert.equal(again.store.values.has('activity/worker-1'), false, 'nothing new happened, so nothing was written again');
  await (await opened(other, [])).cancel();
  await eventually('the cancelled utterance written', () => (again.store.values.get('activity/worker-1') as ActivityRecord | undefined)?.events.map((event) => event.kind).join(' ') === 'opened cancel ended');
  await other.dispose?.();
});

test('a British voice in the settings loads the British lexicon as Kokoro gets ready, and so does changing to one, before it first speaks', async () => {
  const lexicons = (h: Harness): string[] => h.sherpa.ttsConfigs.map((config) => configOf(config).kokoro.lexicon.replace(`${h.directories.placed}/${FULL.id}/`, ''));
  const british = harness();
  await british.store.putJson({ key: 'settings/speech', value: { voice: 'bf_lily' } });
  await ready(british);
  await eventually('the British lexicon loaded', () => lexicons(british).length === 2);
  assert.deepEqual(lexicons(british), ['lexicon-us-en.txt', 'lexicon-gb-en.txt']);

  const changing = harness();
  await ready(changing);
  assert.deepEqual(lexicons(changing), ['lexicon-us-en.txt']);
  await changing.store.putJson({ key: 'settings/speech', value: { voice: 'bm_lewis' } });
  await eventually('the British lexicon loaded', () => lexicons(changing).length === 2);
  assert.deepEqual(lexicons(changing), ['lexicon-us-en.txt', 'lexicon-gb-en.txt']);
});

test('choosing another model gets it ready, saying what it downloads, while an utterance already open goes on, and removes the old one\'s files only once it is ready', async () => {
  const h = harness();
  const engine = await ready(h);
  const audio: Uint8Array[] = [];
  const before = await opened(engine, audio);
  assert.deepEqual(readdirSync(h.directories.placed), [FULL.id]);

  const weights = INT8.files[0] as Remote;
  const body = h.served.get(weights.url) as Uint8Array;
  h.served.delete(weights.url);
  const fetchedBefore = h.fetched.length;
  await save(h, { model: INT8.id });
  await eventually('the switch is tried', () => h.fetched.length > fetchedBefore);
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  const reason = 'Getting Int8 ready on this worker did not finish: models.test answered 404 for model.int8.onnx. It is tried again in 1 min.';
  assert.deepEqual(await engine.probe(), { ready: false, reason });
  assert.deepEqual(await engine.open({ voice: null, language: 'en-US', publish: async () => ({ ok: true, value: undefined }), fail: () => undefined }), { ok: false, unavailable: true, message: reason });
  await eventually('the readiness is in the store', () => activityOf(h)?.readiness?.reason === reason && activityOf(h)?.model === INT8.id);
  assert.ok(existsSync(placed(h, FULL, 'model.onnx')), 'the old model stays until the new one is ready');
  await before.write('Hello there.');
  await before.end();
  assert.ok(bytesOf(audio) > 0, 'the utterance finishes with the model it opened with');

  h.served.set(weights.url, body);
  await save(h, { model: FULL.id });
  await readied(engine);
  const fetchedAgain = h.fetched.length;
  await save(h, { model: INT8.id });
  await eventually('Int8 is loaded', () => configOf(h.sherpa.ttsConfigs.at(-1)).kokoro.model === placed(h, INT8, 'model.int8.onnx'));
  await readied(engine);
  await eventually('the old model is removed', () => readdirSync(h.directories.placed).join() === INT8.id);
  assert.deepEqual(h.fetched.slice(fetchedAgain).map(({ url }) => url), [weights.url], 'what the two share is not downloaded again');
  assert.deepEqual(readdirSync(join(h.directories.placed, INT8.id)).sort(), INT8.files.map(({ name }) => name).sort());
  await eventually('the readiness is in the store', () => activityOf(h)?.readiness?.ready === true && activityOf(h)?.model === INT8.id);
  const engineWide = activityOf(h)?.events.filter((event) => event.stream === '') ?? [];
  assert.deepEqual(engineWide.filter((event) => event.kind === 'switching').map((event) => event.detail), ['From Full to Int8', 'From Int8 to Full', 'From Full to Int8']);
  assert.match(engineWide.find((event) => event.kind === 'settings')?.detail ?? '', /^model Int8, voice af_heart/);
  await eventually('the removal is in the activity', () => activityOf(h)?.events.some((event) => event.kind === 'freed' && event.detail === `Removed from this worker, as Int8 is ready: ${FULL.id}`));
  await engine.dispose?.();
});

test('the voices follow the model: those it lacks are refused, the saved one becomes its own, and an utterance speaks with the speaker of its model', async () => {
  const h = harness();
  const engine = await ready(h);
  await save(h, { model: LATER.id, voice: 'bm_george' });
  await eventually('Later is loaded', () => h.sherpa.ttsConfigs.some((config) => configOf(config).kokoro.model === placed(h, LATER, 'model.onnx')));
  await readied(engine);
  assert.deepEqual(await engine.voices(), [{ id: 'af_maple', title: 'Maple', languages: ['en-US'] }, { id: 'af_sol', title: 'Sol', languages: ['en-US'] }, { id: 'bf_vale', title: 'Vale', languages: ['en-GB'] }]);
  const publish = async () => ({ ok: true as const, value: undefined });
  assert.deepEqual(await engine.open({ voice: 'af_heart', language: 'en-US', publish, fail: () => undefined }), { ok: false, message: 'Later has no voice af_heart; its voices are af_maple, af_sol, bf_vale', retriable: false, field: 'voice' });
  const own = await opened(engine, []);
  await own.write('Hello there.');
  await own.end();
  assert.equal(h.sherpa.requests.at(-1)?.sid, 2, 'George is Vale, the British voice Later has');
  const named = await opened(engine, [], 'af_sol');
  await named.write('Hello there.');
  await named.end();
  assert.equal(h.sherpa.requests.at(-1)?.sid, 1);
  await engine.dispose?.();
});

test('the files an earlier version kept in the engine\'s directory itself are taken into the model\'s own, never downloaded again, and then removed', async () => {
  const flat = (h: Harness): void => {
    mkdirSync(h.directories.placed, { recursive: true });
    for (const { remote, bytes } of served.filter(({ remote }) => INT8.files.includes(remote))) writeFileSync(join(h.directories.placed, remote.name), bytes);
  };
  const keeping = harness();
  flat(keeping);
  await save(keeping, { model: INT8.id });
  const kept = await ready(keeping);
  await eventually('the flat files are removed', () => readdirSync(keeping.directories.placed).join() === INT8.id);
  assert.deepEqual(keeping.fetched, []);
  await kept.dispose?.();

  const moving = harness();
  flat(moving);
  const moved = await ready(moving);
  await eventually('the flat files are removed', () => readdirSync(moving.directories.placed).join() === FULL.id);
  assert.deepEqual(moving.fetched.map(({ url }) => url), [FULL.files[0]?.url], 'with no saved model it moves to the default, downloading its weights alone');
  await moved.dispose?.();
});

test('a model given up for another while it downloads stops downloading, and the last one chosen is the one that gets ready', async () => {
  const h = harness();
  for (const { remote, bytes } of served) h.served.set(remote.url, bytes);
  let began = 0;
  let stopped = 0;
  const machine = { ...h.machine, fetch: (async (input, init) => {
    if (!String(input).includes(`${FULL.id}/model.onnx`)) return h.machine.fetch(input, init);
    began += 1;
    return new Promise<Response>((_, reject) => { init?.signal?.addEventListener('abort', () => { stopped += 1; reject(new Error('aborted')); }); });
  }) as typeof fetch };
  const engine = kokoro(contextOf(h), machine, HERE);
  await eventually('Full is downloading', () => began === 1);
  await save(h, { model: INT8.id });
  await save(h, { model: LATER.id });
  await readied(engine);
  assert.deepEqual([began, stopped], [1, 1]);
  await eventually('Later alone is left', () => readdirSync(h.directories.placed).join() === LATER.id);
  assert.deepEqual(h.sherpa.ttsConfigs.map((config) => configOf(config).kokoro.model), [placed(h, LATER, 'model.onnx')]);
  assert.equal(activityOf(h)?.events.some((event) => event.kind === 'failed'), false, 'giving a model up is no failure');
  await engine.dispose?.();
});

test('settings that cannot be read leave the defaults in use, saying so, and are read again', async () => {
  const h = harness();
  await save(h, { model: INT8.id });
  const getJson = h.store.getJson;
  h.store.getJson = async () => { throw new Error('the store is offline'); };
  let again: () => void = () => undefined;
  const later = h.machine.later;
  h.machine.later = (ms, fn) => {
    if (ms !== 60_000) return later(ms, fn);
    again = fn;
    return () => undefined;
  };
  const engine = await ready(h);
  assert.equal(configOf(h.sherpa.ttsConfigs[0]).kokoro.model, placed(h, FULL, 'model.onnx'));
  await eventually('the failure is in the activity', () => activityOf(h)?.events.some((event) => event.kind === 'error' && event.detail === 'The settings could not be read, so those in use stay: the store is offline'));
  h.store.getJson = getJson;
  again();
  await eventually('the saved model is loaded', () => h.sherpa.ttsConfigs.some((config) => configOf(config).kokoro.model === placed(h, INT8, 'model.int8.onnx')));
  await readied(engine);
  await engine.dispose?.();
});
