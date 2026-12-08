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
