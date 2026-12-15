import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BAND_EDGES, BANDS, FRAME_MS, type Frames, Levels } from '../src/levels.ts';

const RATE = 24000;
const tone = (hz: number, ms: number, loudness: number): Float32Array => Float32Array.from({ length: (RATE * ms) / 1000 }, (_, at) => Math.sin((2 * Math.PI * hz * at) / RATE) * loudness);

test('a tone is as loud as it is, and in the band its pitch is in alone', () => {
  for (const [band, from] of BAND_EDGES.slice(0, BANDS).entries()) {
    const hz = Math.sqrt(from * (BAND_EDGES[band + 1] ?? 0));
    const { loudness, bands } = new Levels(RATE).of(tone(hz, 200, 0.02));
    assert.equal(loudness.length, 5);
    assert.equal(loudness[2], 0.39, '22 dB below what is 1, of 36');
    const heard = bands[2] ?? [];
    assert.equal(heard.length, BANDS);
    assert.equal(heard.indexOf(Math.max(...heard)), band, `${Math.round(hz)} Hz gave ${heard.join(' ')}`);
    assert.ok(heard.every((value, other) => other === band || value < (heard[band] ?? 0) - 0.3), `${Math.round(hz)} Hz gave ${heard.join(' ')}`);
  }
});

test('silence is 0, the loudest is 1, and twice as loud is a step of the same size anywhere between', () => {
  const at = (loudness: number): number => new Levels(RATE).of(tone(300, 80, loudness)).loudness[1] ?? Number.NaN;
  assert.deepEqual([at(0), at(0.001), at(1)], [0, 0, 1]);
  assert.ok(Math.abs(at(0.04) - at(0.02) - (at(0.16) - at(0.08))) <= 0.011);
  assert.deepEqual(new Levels(RATE).of(new Float32Array(960)).bands, [Array(BANDS).fill(0)]);
});

test('audio that comes in pieces gives the frames it gives whole, each timed from where it begins', () => {
  const audio = Float32Array.from([...tone(150, 130, 0.1), ...tone(900, 170, 0.3), ...tone(5000, 95, 0.05)]);
  const whole = new Levels(RATE).of(audio, true);
  assert.equal(whole.loudness.length, Math.ceil(395 / FRAME_MS));
  const levels = new Levels(RATE);
  const joined: Frames = { fromMs: 0, loudness: [], bands: [] };
  for (let at = 0; at < audio.length; at += 1111) {
    const some = levels.of(audio.subarray(at, at + 1111));
    assert.equal(some.fromMs, joined.loudness.length * FRAME_MS);
    joined.loudness.push(...some.loudness);
    joined.bands.push(...some.bands);
  }
  const rest = levels.of(new Float32Array(0), true);
  joined.loudness.push(...rest.loudness);
  joined.bands.push(...rest.bands);
  assert.deepEqual(joined, whole);
  assert.deepEqual(levels.of(new Float32Array(0), true).loudness, [], 'and nothing more once there is none');
});
