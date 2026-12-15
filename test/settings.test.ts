import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, settingsOf, threadsFor } from '../src/settings.ts';
import { DEFAULT_MODEL, MODELS, modelOf } from '../src/models.ts';
import { genderOf, V1_0, V1_1, voiceFor } from '../src/voices.ts';

test('settings missing or of the wrong type are their defaults: Kokoro v1.0 in full precision, Heart, Kokoro\'s own pace, threads chosen', () => {
  assert.deepEqual(DEFAULT_SETTINGS, { model: 'kokoro-v1.0', voice: 'af_heart', speed: 1, threads: 0 });
  for (const stored of [null, undefined, 'af_bella', 42, [], {}]) assert.deepEqual(settingsOf(stored), DEFAULT_SETTINGS);
  assert.deepEqual(settingsOf({ model: 1, voice: 7, speed: 'fast', threads: null }), DEFAULT_SETTINGS);
  assert.deepEqual(settingsOf({ voice: 'bm_george', speed: 1.26, threads: 2 }), { model: 'kokoro-v1.0', voice: 'bm_george', speed: 1.26, threads: 2 });
  assert.deepEqual(settingsOf({ voice: 'bm_george', speed: 1.26, firstPhraseEarly: true, threads: 2 }), { model: 'kokoro-v1.0', voice: 'bm_george', speed: 1.26, threads: 2 }, 'what an earlier version saved is read without what it no longer has');
  assert.equal(settingsOf({ voice: '' }).voice, '');
});

test('speed is held from 0.5 to 2, threads from 0 to 16 and whole, and a voice Kokoro does not offer is Heart', () => {
  assert.equal(settingsOf({ speed: 0.1 }).speed, 0.5);
  assert.equal(settingsOf({ speed: 9 }).speed, 2);
  assert.equal(settingsOf({ speed: 1.2649 }).speed, 1.26);
  assert.equal(settingsOf({ speed: Number.NaN }).speed, 1);
  assert.equal(settingsOf({ threads: -3 }).threads, 0);
  assert.equal(settingsOf({ threads: 99 }).threads, 16);
  assert.equal(settingsOf({ threads: 2.6 }).threads, 3);
  assert.equal(settingsOf({ voice: 'zf_xiaobei' }).voice, 'af_heart');
  assert.equal(threadsFor(settingsOf({ threads: 0 }), 24), 8);
  assert.equal(threadsFor(settingsOf({ threads: 0 }), 2), 1);
  assert.equal(threadsFor(settingsOf({ threads: 6 }), 2), 6);
});

test('a saved model that is none offered is the default, and the saved voice follows the model: one it lacks is its own of the same accent', () => {
  assert.equal(settingsOf({ model: 'kokoro-v9' }).model, DEFAULT_MODEL);
  assert.equal(settingsOf({ model: 'kokoro-v1.0-int8', voice: 'bm_george' }).voice, 'bm_george');
  assert.equal(settingsOf({ model: 'kokoro-v1.1-zh' }).voice, 'af_maple');
  assert.equal(settingsOf({ model: 'kokoro-v1.1-zh', voice: 'am_adam' }).voice, 'af_maple');
  assert.equal(settingsOf({ model: 'kokoro-v1.1-zh', voice: 'bm_george' }).voice, 'bf_vale');
  assert.equal(settingsOf({ model: 'kokoro-v1.1-zh', voice: 'af_sol' }).voice, 'af_sol');
  assert.equal(settingsOf({ model: 'kokoro-v1.1-zh', voice: '' }).voice, '');
  assert.equal(settingsOf({ voice: 'bf_vale' }).voice, 'bf_emma');
});

test('each model is pinned whole: every file at a fixed revision with its size and SHA-256, under names that differ, and the voices it names are its own', () => {
  assert.equal(new Set(MODELS.map(({ id }) => id)).size, MODELS.length);
  for (const model of MODELS) {
    assert.match(model.id, /^[a-z0-9.-]+$/);
    assert.deepEqual(model.files.map(({ name }) => name), [model.weights, 'voices.bin', 'tokens.txt', 'lexicon-us-en.txt', 'lexicon-gb-en.txt']);
    for (const file of model.files) {
      assert.match(file.url, new RegExp(`^https://huggingface\\.co/csukuangfj/[a-z0-9_-]+/resolve/[0-9a-f]{40}/${file.name.replaceAll('.', '\\.')}$`));
      assert.match(file.sha256, /^[0-9a-f]{64}$/);
      assert.ok(file.bytes > 0);
    }
    assert.equal(voiceFor(model.voices, model.voices.us, 'en-US')?.accent, 'us');
    assert.equal(voiceFor(model.voices, model.voices.gb, 'en-US')?.accent, 'gb');
    assert.equal(model.voices.all[0]?.id, model.voices.us);
  }
  assert.equal(modelOf('').id, DEFAULT_MODEL);
});

test('a voice the caller asks for wins, else the settings\' voice, else Emma for British English and Heart for the rest', () => {
  assert.equal(voiceFor(V1_0, 'bm_george', 'en-US', 'af_bella')?.id, 'bm_george');
  assert.equal(voiceFor(V1_0, 'nobody', 'en-US', 'af_bella'), null);
  assert.equal(voiceFor(V1_0, null, 'en-GB', 'af_bella')?.id, 'af_bella');
  assert.equal(voiceFor(V1_0, null, 'en-GB', 'af_heart')?.id, 'af_heart');
  assert.equal(voiceFor(V1_0, null, 'en-GB', '')?.id, 'bf_emma');
  assert.equal(voiceFor(V1_0, null, 'en-US', '')?.id, 'af_heart');
  assert.equal(voiceFor(V1_0, null, 'en-GB')?.id, 'bf_emma');
  assert.equal(voiceFor(V1_1, null, 'en-GB')?.id, 'bf_vale');
  assert.equal(voiceFor(V1_1, 'af_heart', 'en-US'), null);
});

test('each voice is female or male by its id', () => {
  const of = (id: string) => genderOf(V1_0.all.find((voice) => voice.id === id)!);
  assert.deepEqual(['af_heart', 'am_adam', 'bf_emma', 'bm_george'].map(of), ['female', 'male', 'female', 'male']);
  assert.equal(V1_0.all.filter((voice) => genderOf(voice) === 'male').length, 13);
});
