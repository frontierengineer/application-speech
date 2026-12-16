import type { Failure, Result, Unavailable } from '../../application';
import { BANDS, FRAME_MS, type Frames } from './levels.ts';

// The levels of the utterances spoken lately, in the host bundle's memory: what
// each engine reports, handed on to whoever follows that utterance, from its
// start however late they come.

// One more than this many utterances forgets the one longest without a report.
export const HELD = 64;
// How long a follower waits for an utterance that no engine has reported yet,
// as the caller may have its id a moment before the engine's first report.
export const WAIT_MS = 3000;

// What a follower is handed: the next frames, and whether there are no more.
export type Heard = Frames & { frameMs: number; last: boolean };

interface Follower { publish(heard: Heard): Promise<Result>; end(): void; before: Promise<unknown> }
interface Followed { loudness: number[]; bands: number[][]; last: boolean; followers: Set<Follower> }

const refused = (message: string, field: string): Failure => ({ ok: false, message, retriable: false, field });
const isId = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= 200;
const isLevel = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1;
const areLevels = (value: unknown): value is number[] => Array.isArray(value) && value.every(isLevel);

export class Following {
  private readonly utterances = new Map<string, Followed>();
  private readonly awaited = new Map<string, Set<() => void>>();

  report({ id, fromMs, loudness, bands, last }: Record<string, unknown>): Failure | Record<string, never> {
    if (!isId(id)) return refused('id is the utterance\'s.', 'id');
    if (!areLevels(loudness)) return refused('loudness is a list of numbers from 0 to 1.', 'loudness');
    if (!Array.isArray(bands) || bands.length !== loudness.length || !bands.every((each) => areLevels(each) && each.length === BANDS)) return refused(`bands is a list of ${BANDS} numbers from 0 to 1 for each of loudness.`, 'bands');
    const held = this.utterances.get(id) ?? { loudness: [], bands: [], last: false, followers: new Set() };
    if (held.last) return refused('the utterance has had its last levels.', 'id');
    if (fromMs !== held.loudness.length * FRAME_MS) return refused(`the next levels are from ${held.loudness.length * FRAME_MS} ms.`, 'fromMs');
    held.loudness.push(...loudness);
    held.bands.push(...(bands as number[][]));
    held.last = last === true;
    this.utterances.delete(id);
    this.utterances.set(id, held);
    const [oldest] = this.utterances.keys();
    if (this.utterances.size > HELD && oldest !== undefined) this.forget(oldest);
    if (loudness.length > 0 || held.last) for (const follower of held.followers) this.hand(held, follower, fromMs);
    for (const arrived of this.awaited.get(id) ?? []) arrived();
    return {};
  }

  // Answers what to call once the follower has left.
  async follow(id: unknown, publish: (heard: Heard) => Promise<Result>, end: () => void): Promise<(() => void) | Failure | Unavailable> {
    if (!isId(id)) return refused('id is the utterance\'s, from the answer to speak().', 'id');
    const held = this.utterances.get(id) ?? await this.arrival(id);
    if (held === undefined) return { ok: false, unavailable: true, message: 'Speech is not speaking an utterance with this id, and has not lately.' };
    const follower: Follower = { publish, end, before: Promise.resolve() };
    held.followers.add(follower);
    this.hand(held, follower, 0);
    return () => void held.followers.delete(follower);
  }

  // A follower that is slow to take one waits alone for the next.
  private hand(held: Followed, follower: Follower, fromMs: number): void {
    const from = fromMs / FRAME_MS;
    const heard: Heard = { frameMs: FRAME_MS, fromMs, loudness: held.loudness.slice(from), bands: held.bands.slice(from), last: held.last };
    follower.before = follower.before.then(() => follower.publish(heard)).then((taken) => {
      if (!taken.ok) held.followers.delete(follower);
      else if (heard.last) follower.end();
    });
  }

  private forget(id: string): void {
    for (const follower of this.utterances.get(id)?.followers ?? []) follower.end();
    this.utterances.delete(id);
  }

  private arrival(id: string): Promise<Followed | undefined> {
    return new Promise((done) => {
      const waiting = this.awaited.get(id) ?? new Set();
      this.awaited.set(id, waiting);
      const over = (): void => {
        clearTimeout(timer);
        waiting.delete(over);
        if (waiting.size === 0) this.awaited.delete(id);
        done(this.utterances.get(id));
      };
      const timer = setTimeout(over, WAIT_MS);
      waiting.add(over);
    });
  }
}
