import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pcmOf, trimmed } from '../src/pcm.ts';

// 100 samples a second: a tenth of a second is 10 of them.
const clip = (before: number, voiced: number, after: number): Float32Array => Float32Array.from([...Array(before).fill(0.005), ...Array(voiced).fill(0.5), ...Array(after).fill(-0.005)] as number[]);

test('samples become 16-bit little-endian PCM, and one past full scale is held to it', () => {
  assert.deepEqual([...new Int16Array(pcmOf(Float32Array.from([0, 1, -1, 2, -2, 0.5])).buffer)], [0, 32767, -32767, 32767, -32767, 16384]);
});

test('the silence around a sentence is cut to a tenth of a second before and a quarter after, and the pauses within it stay', () => {
  assert.equal(trimmed(clip(30, 40, 46), 100).length, 10 + 40 + 25);
  assert.equal(trimmed(clip(30, 40, 46), 100)[10], 0.5, 'the voice starts after a tenth of a second');
  assert.equal(trimmed(clip(4, 40, 6), 100).length, 4 + 40 + 6, 'less silence than that is left as it is');
  const paused = Float32Array.from([...clip(30, 20, 50), ...clip(0, 20, 46)]);
  assert.equal(trimmed(paused, 100).length, 10 + 20 + 50 + 20 + 25);
  assert.equal(trimmed(clip(30, 0, 30), 100).length, 0, 'silence alone is nothing to say');
  assert.equal(trimmed(new Float32Array(0), 100).length, 0);
});
