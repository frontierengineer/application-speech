import type { SurfaceContext, Utterance } from '../../../application';
import type { Heard } from '../following.ts';
import { BANDS } from '../levels.ts';
import { h } from './dom.ts';

// An utterance's sound as it is heard: a bar for each band, lowest first, as
// tall as that band is loud now. The levels come ahead of the sound, so the
// utterance's own events say where in them the sound is.
export interface Voice {
  element: HTMLElement;
  // Nothing moves until the utterance's sound starts, and a Frontier from
  // before utterances had an id leaves the bars still.
  follow(utterance: Utterance): Promise<void>;
  // Its sound goes on from playedMs, or stands still there.
  heard(playedMs: number, playing: boolean): void;
  stop(): void;
}

export function voiceOf(context: SurfaceContext): Voice {
  const bars = Array.from({ length: BANDS }, () => h('i'));
  const element = h('div', { class: 'voice', 'aria-hidden': 'true' }, bars);
  let frameMs = 1;
  let bands: number[][] = [];
  let at = 0;
  let since: number | null = null;
  let turn = 0;
  let drawing = 0;

  const draw = (): void => {
    const frame = (at + (since === null ? 0 : performance.now() - since)) / frameMs;
    const [now, next, into] = [bands[Math.floor(frame)], bands[Math.floor(frame) + 1], frame % 1];
    for (const [band, bar] of bars.entries()) {
      const level = (now?.[band] ?? 0) * (1 - into) + (next?.[band] ?? 0) * into;
      bar.style.setProperty('--level', level.toFixed(3));
    }
    drawing = since === null ? 0 : requestAnimationFrame(draw);
  };
  const stop = (): void => {
    turn += 1;
    cancelAnimationFrame(drawing);
    bands = [];
    at = 0;
    since = null;
    draw();
  };
  let leave: () => void = () => undefined;

  return {
    element,
    async follow(utterance) {
      const own = turn;
      if ((utterance.id as string | undefined) === undefined) return;
      const followed = await context.methods.subscribe<Heard>(utterance.applicationId, 'follow-levels', { id: utterance.id }, (heard) => {
        if (own !== turn) return;
        frameMs = heard.frameMs;
        bands.push(...heard.bands);
      });
      if (!followed.ok) {
        void context.logger.warn(`The sample's levels could not be followed, so its bars stay still: ${followed.message}`);
        return;
      }
      if (own === turn) leave = () => followed.value.unsubscribe();
      else followed.value.unsubscribe();
    },
    heard(playedMs, playing) {
      cancelAnimationFrame(drawing);
      at = playedMs;
      since = playing ? performance.now() : null;
      draw();
    },
    stop() {
      leave();
      leave = () => undefined;
      stop();
    },
  };
}
