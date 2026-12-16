// How loud what is spoken is, and where in its sound the loudness lies, for a
// view to draw while it is heard: a frame for every 40 ms of the utterance's
// own audio. Each value is from 0, too quiet to be heard beside the rest, to 1,
// as loud as Kokoro's voices get there, even steps of it being even steps to the
// ear. A band has its own 1, as a voice has far less in its s than in its
// vowels, and would hardly move it otherwise.

export const FRAME_MS = 40;
// The bands' edges in Hz, each about as wide to the ear as the next: the first
// holds the voice's pitch, the middle ones its vowels, the last its s and t.
export const BAND_EDGES = [80, 200, 400, 700, 1100, 1700, 2600, 4200, 8000] as const;
export const BANDS = BAND_EDGES.length - 1;

// In dB below the loudest a tone can be: what all of the voices together get
// above for one frame in a hundred, of the whole sound and of each band. What
// is 0 is that much below it.
const LOUDEST_DB = -15;
const BAND_LOUDEST_DB = [-18, -19, -18, -24, -26, -30, -32, -29] as const;
const RANGE_DB = 36;

export type Frames = {
  // Where in the utterance's audio the first of them begins.
  fromMs: number;
  // One of each for every FRAME_MS of it.
  loudness: number[];
  bands: number[][];
};

const scaled = (power: number, loudestDb: number): number => {
  const value = 1 + (10 * Math.log10(power + 1e-12) - loudestDb) / RANGE_DB;
  return Math.round(Math.max(0, Math.min(1, value)) * 100) / 100;
};

// The power of each frequency of real samples, as many as a power of two;
// cosines and sines are those of each step of a whole turn of as many.
function spectrumOf(samples: Float64Array, cosines: Float64Array, sines: Float64Array): Float64Array {
  const size = samples.length;
  const real = new Float64Array(size);
  const imaginary = new Float64Array(size);
  for (let at = 0, reversed = 0; at < size; at++) {
    real[reversed] = samples[at] ?? 0;
    let bit = size >> 1;
    for (; bit > 0 && (reversed & bit) !== 0; bit >>= 1) reversed ^= bit;
    reversed ^= bit;
  }
  for (let span = 2; span <= size; span *= 2) {
    const apart = size / span;
    for (let step = 0; step < span / 2; step++) {
      const cos = cosines[step * apart] ?? 0;
      const sin = sines[step * apart] ?? 0;
      for (let from = step; from < size; from += span) {
        const to = from + span / 2;
        const r = (real[to] ?? 0) * cos - (imaginary[to] ?? 0) * sin;
        const i = (real[to] ?? 0) * sin + (imaginary[to] ?? 0) * cos;
        real[to] = (real[from] ?? 0) - r;
        imaginary[to] = (imaginary[from] ?? 0) - i;
        real[from] = (real[from] ?? 0) + r;
        imaginary[from] = (imaginary[from] ?? 0) + i;
      }
    }
  }
  return Float64Array.from({ length: size / 2 }, (_, at) => (real[at] ?? 0) ** 2 + (imaginary[at] ?? 0) ** 2);
}

// The frames of one utterance, whose audio comes a piece at a time.
export class Levels {
  private readonly rate: number;
  private readonly size: number;
  private readonly hann: Float64Array;
  private readonly cosines: Float64Array;
  private readonly sines: Float64Array;
  // What the powers of a sound add up to when its samples' mean square is 1, so
  // that a band is measured as the whole is.
  private readonly whole: number;
  private held = new Float32Array(0);
  private frames = 0;

  constructor(rate: number) {
    this.rate = rate;
    this.size = 2 ** Math.ceil(Math.log2((rate * FRAME_MS) / 1000));
    this.hann = Float64Array.from({ length: this.size }, (_, at) => 0.5 - 0.5 * Math.cos((2 * Math.PI * at) / this.size));
    this.cosines = Float64Array.from({ length: this.size / 2 }, (_, at) => Math.cos((-2 * Math.PI * at) / this.size));
    this.sines = Float64Array.from({ length: this.size / 2 }, (_, at) => Math.sin((-2 * Math.PI * at) / this.size));
    this.whole = this.hann.reduce((sum, each) => sum + each * each, 0) * (this.size / 2);
  }

  // The frames that these samples complete, what is left being held for the
  // next ones; last is whether there are none, so that what is left is a frame.
  of(samples: Float32Array, last = false): Frames {
    const step = Math.round((this.rate * FRAME_MS) / 1000);
    const audio = new Float32Array(this.held.length + samples.length);
    audio.set(this.held);
    audio.set(samples, this.held.length);
    const count = last ? Math.ceil(audio.length / step) : Math.floor(audio.length / step);
    const made: Frames = { fromMs: this.frames * FRAME_MS, loudness: [], bands: [] };
    for (let frame = 0; frame < count; frame++) {
      const own = audio.subarray(frame * step, (frame + 1) * step);
      made.loudness.push(scaled(own.reduce((sum, sample) => sum + sample * sample, 0) / step, LOUDEST_DB));
      made.bands.push(this.bandsOf(own));
    }
    this.held = audio.slice(count * step);
    this.frames += count;
    return made;
  }

  private bandsOf(samples: Float32Array): number[] {
    const offset = (this.size - samples.length) >> 1;
    const windowed = Float64Array.from(this.hann, (weight, at) => weight * (samples[at - offset] ?? 0));
    const powers = spectrumOf(windowed, this.cosines, this.sines);
    const hz = this.rate / this.size;
    return Array.from({ length: BANDS }, (_, band) => {
      const from = Math.max(1, Math.round((BAND_EDGES[band] ?? 0) / hz));
      const to = Math.max(from + 1, Math.round((BAND_EDGES[band + 1] ?? 0) / hz));
      let sum = 0;
      for (let at = from; at < to && at < powers.length; at++) sum += powers[at] ?? 0;
      return scaled(sum / this.whole, BAND_LOUDEST_DB[band] ?? LOUDEST_DB);
    });
  }
}
