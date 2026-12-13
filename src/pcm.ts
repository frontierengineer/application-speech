// The platform carries audio as 16-bit signed little-endian PCM, one channel;
// sherpa-onnx gives samples as floats from -1 to 1.

export function pcmOf(samples: Float32Array): Uint8Array {
  const audio = new Uint8Array(samples.length * 2);
  const view = new DataView(audio.buffer);
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index] ?? 0));
    view.setInt16(index * 2, Math.round(sample * 32767), true);
  }
  return audio;
}

// Kokoro leaves about a third of a second of silence before a sentence and
// half a second after it. This much is kept, so sentences follow one another
// as in speech, and the first is heard sooner.
const BEFORE_SECONDS = 0.1;
const AFTER_SECONDS = 0.25;
const SILENCE = 0.01;

export function trimmed(samples: Float32Array, rate: number): Float32Array {
  const silent = (index: number): boolean => Math.abs(samples[index] ?? 0) <= SILENCE;
  let first = 0;
  while (first < samples.length && silent(first)) first += 1;
  let last = samples.length - 1;
  while (last > first && silent(last)) last -= 1;
  return first === samples.length ? samples.subarray(0, 0) : samples.subarray(Math.max(0, first - Math.round(BEFORE_SECONDS * rate)), last + 1 + Math.round(AFTER_SECONDS * rate));
}
