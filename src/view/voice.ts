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
  // before utterances had an id leaves the bars still. Levels lost while the
  // utterance lasts are followed again, from its start.
  follow(utterance: Utterance): Promise<void>;
  // Its sound goes on from playedMs, or stands still there.
  heard(playedMs: number, playing: boolean): void;
  stop(): void;
}

// How long after levels that were lost could not be followed again they are asked for once more.
const AGAIN_MS = 1000;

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
  let again: ReturnType<typeof setTimeout> | undefined;

  return {
    element,
    async follow(utterance) {
      const own = turn;
      if ((utterance.id as string | undefined) === undefined) return;
      const open = async (after: boolean): Promise<void> => {
        const followed = await context.methods.subscribe<Heard>(utterance.applicationId, 'follow-levels', { id: utterance.id }, (heard) => {
          if (own !== turn) return;
          frameMs = heard.frameMs;
          const from = Math.round(heard.fromMs / heard.frameMs);
          bands.length = Math.min(bands.length, from);
          while (bands.length < from) bands.push([]);
          bands.push(...heard.bands);
        });
        if (!followed.ok) {
          if (own !== turn) return;
          if (after && ('unavailable' in followed || followed.retriable)) again = setTimeout(() => void open(true), AGAIN_MS);
          else void context.logger.warn(`The sample's levels could not be followed, so its bars stay still: ${followed.message}`);
          return;
        }
        if (own !== turn) {
          followed.value.unsubscribe();
          return;
        }
        leave = () => followed.value.unsubscribe();
        followed.value.onLost?.((failure) => {
          if (own === turn && failure.retriable) void open(true);
        });
      };
      await open(false);
    },
    heard(playedMs, playing) {
      cancelAnimationFrame(drawing);
      at = playedMs;
      since = playing ? performance.now() : null;
      draw();
    },
    stop() {
      clearTimeout(again);
      leave();
      leave = () => undefined;
      stop();
    },
  };
}
