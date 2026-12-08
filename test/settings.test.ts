import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, settingsOf, threadsFor } from '../src/settings.ts';
import { genderOf, VOICES, voiceFor } from '../src/voices.ts';

test('settings missing or of the wrong type are their defaults: Heart, Kokoro\'s own pace, the first phrase early, threads chosen', () => {
  assert.deepEqual(DEFAULT_SETTINGS, { voice: 'af_heart', speed: 1, firstPhraseEarly: true, threads: 0 });
  for (const stored of [null, undefined, 'af_bella', 42, [], {}]) assert.deepEqual(settingsOf(stored), DEFAULT_SETTINGS);
  assert.deepEqual(settingsOf({ voice: 7, speed: 'fast', firstPhraseEarly: 'yes', threads: null }), DEFAULT_SETTINGS);
  assert.deepEqual(settingsOf({ voice: 'bm_george', speed: 1.26, firstPhraseEarly: false, threads: 2 }), { voice: 'bm_george', speed: 1.26, firstPhraseEarly: false, threads: 2 });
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
  assert.equal(threadsFor(settingsOf({ threads: 0 }), 24), 4);
  assert.equal(threadsFor(settingsOf({ threads: 0 }), 2), 1);
  assert.equal(threadsFor(settingsOf({ threads: 6 }), 2), 6);
});

test('a voice the caller asks for wins, else the settings\' voice, else Emma for British English and Heart for the rest', () => {
  assert.equal(voiceFor('bm_george', 'en-US', 'af_bella')?.id, 'bm_george');
  assert.equal(voiceFor('nobody', 'en-US', 'af_bella'), null);
  assert.equal(voiceFor(null, 'en-GB', 'af_bella')?.id, 'af_bella');
  assert.equal(voiceFor(null, 'en-GB', 'af_heart')?.id, 'af_heart');
  assert.equal(voiceFor(null, 'en-GB', '')?.id, 'bf_emma');
  assert.equal(voiceFor(null, 'en-US', '')?.id, 'af_heart');
  assert.equal(voiceFor(null, 'en-GB')?.id, 'bf_emma');
});

test('each voice is female or male by its id', () => {
  const of = (id: string) => genderOf(VOICES.find((voice) => voice.id === id)!);
  assert.deepEqual(['af_heart', 'am_adam', 'bf_emma', 'bm_george'].map(of), ['female', 'male', 'female', 'male']);
  assert.equal(VOICES.filter((voice) => genderOf(voice) === 'male').length, 13);
});
