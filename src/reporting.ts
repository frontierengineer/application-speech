import type { Methods } from '../../application';
import { type Frames, Levels } from './levels.ts';

// Tells Speech's own host how loud an utterance is as it is spoken, for whoever
// follows it there by the utterance's id. The audio never waits for this, and
// an utterance is spoken the same when the host takes none of it.
export interface Reporting {
  // The utterance's next audio, as it is handed on to be heard.
  add(samples: Float32Array): void;
  // It has no more.
  end(): void;
}

const NONE: Reporting = { add() {}, end() {} };

// A Frontier from before utterances had an id hands over none, so nobody can
// name the utterance to follow it, and nothing is worked out.
export function reporting(methods: Methods, applicationId: string, id: string | undefined, rate: number): Reporting {
  if (id === undefined) return NONE;
  const levels = new Levels(rate);
  // What the host has yet to take: one call at a time, so that it has them in
  // order, each with everything that came while the one before was on its way.
  let waiting: Frames = { fromMs: 0, loudness: [], bands: [] };
  let last = false;
  let sending = false;
  let refused = false;

  const send = async (): Promise<void> => {
    if (sending || refused) return;
    sending = true;
    for (let more = true; more && !refused;) {
      const sent = waiting;
      const ending = last;
      waiting = { fromMs: sent.fromMs, loudness: [], bands: [] };
      const taken = await methods.call(applicationId, 'report-levels', { id, ...sent, last: ending }).catch(() => null);
      if (taken?.ok !== true) refused = true;
      more = waiting.loudness.length > 0 || last !== ending;
    }
    sending = false;
  };
  const take = (samples: Float32Array, ending: boolean): void => {
    if (refused || last) return;
    const { fromMs, loudness, bands } = levels.of(samples, ending);
    if (waiting.loudness.length === 0) waiting.fromMs = fromMs;
    waiting.loudness.push(...loudness);
    waiting.bands.push(...bands);
    last = ending;
    void send();
  };
  // The host knows the id from the start, before there is any audio.
  void send();
  return {
    add: (samples) => take(samples, false),
    end: () => take(new Float32Array(0), true),
  };
}
