import type { Result, StorePutOptions } from '../../application';
import type { Machine } from './machine.ts';

// What the engine did on its worker, and how long each step took, for the
// Speech activity panel. stream is the utterance's own short id, or '' for
// what concerns the engine as a whole; ms is the step's duration, when it
// has one, and audioMs how much audio it made or published.
export interface ActivityEvent {
  at: number;
  stream: string;
  kind: string;
  detail: string;
  ms?: number;
  audioMs?: number;
}

// What the engine's probe says: ready, or why not and how far it has got.
export interface Readiness {
  ready: boolean;
  reason: string;
}

// What is kept in the store at activityKey(workerId). model is the id of the
// model the engine speaks with, or is getting ready; readiness is null once
// the engine is taken off the worker.
export interface ActivityRecord {
  workerId: string;
  workerName: string;
  model: string;
  readiness: Readiness | null;
  voice: string;
  updatedAt: number;
  events: ActivityEvent[];
}

const readinessOf = (value: unknown): Readiness | null => {
  const given = value !== null && typeof value === 'object' ? (value as Partial<Readiness>) : {};
  return typeof given.ready === 'boolean' ? { ready: given.ready, reason: typeof given.reason === 'string' ? given.reason : '' } : null;
};

// A record as the store holds it, or null for what is none. One an earlier
// version wrote names no model and tells no readiness.
export function recordOf(value: unknown): ActivityRecord | null {
  if (value === null || typeof value !== 'object') return null;
  const record = value as Partial<ActivityRecord>;
  if (typeof record.workerId !== 'string' || !Array.isArray(record.events)) return null;
  return {
    workerId: record.workerId,
    workerName: typeof record.workerName === 'string' ? record.workerName : record.workerId,
    model: typeof record.model === 'string' ? record.model : '',
    readiness: readinessOf(record.readiness),
    voice: typeof record.voice === 'string' ? record.voice : '',
    updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : 0,
    events: record.events,
  };
}

export const ACTIVITY_PREFIX = 'activity/';
export const KEPT_EVENTS = 300;
export const WRITE_EVERY_MS = 250;
export const TEXT_WITHIN_MS = 100;

export const activityKey = (workerId: string): string => `${ACTIVITY_PREFIX}${workerId.replace(/[^A-Za-z0-9._-]/g, '_') || 'worker'}`;

export interface ActivityStore {
  putJson(options: StorePutOptions<unknown>): Promise<Result>;
}

export interface ActivityWorker {
  id: string;
  title(): string;
}

// The last KEPT_EVENTS events, in memory, written to the store at most every
// WRITE_EVERY_MS and only once something changed. Nothing here throws.
export class Activity {
  private events: ActivityEvent[] = [];
  private model = '';
  private readiness: Readiness | null = null;
  private voice = '';
  private changed = false;
  private closed = false;
  private writing: Promise<void> | null = null;
  private lastWrite = Number.NEGATIVE_INFINITY;
  private stopTimer: (() => void) | null = null;
  private readonly texts = new WeakMap<ActivityEvent, { chars: number; writes: number; lastAt: number }>();
  private readonly store: ActivityStore;
  private readonly machine: Machine;
  private readonly worker: ActivityWorker;
  readonly key: string;

  constructor(store: ActivityStore, machine: Machine, worker: ActivityWorker) {
    this.store = store;
    this.machine = machine;
    this.worker = worker;
    this.key = activityKey(worker.id);
  }

  record(stream: string, kind: string, detail: string, extra: { ms?: number; audioMs?: number } = {}): ActivityEvent {
    const event: ActivityEvent = { at: this.machine.now(), stream, kind, detail };
    if (extra.ms !== undefined) event.ms = Math.round(extra.ms);
    if (extra.audioMs !== undefined) event.audioMs = Math.round(extra.audioMs);
    this.events.push(event);
    if (this.events.length > KEPT_EVENTS) this.events.splice(0, this.events.length - KEPT_EVENTS);
    this.touch();
    return event;
  }

  // Text written to an utterance: many small writes within TEXT_WITHIN_MS of
  // each other, with nothing else between them, are one event.
  received(stream: string, chars: number): void {
    const last = this.latest(stream);
    const now = this.machine.now();
    const so = last !== undefined && last.kind === 'text' ? this.texts.get(last) : undefined;
    if (last !== undefined && so !== undefined && now - so.lastAt <= TEXT_WITHIN_MS) {
      so.chars += chars;
      so.writes += 1;
      so.lastAt = now;
      last.detail = `${so.chars} chars in ${so.writes} writes`;
      last.ms = now - last.at;
      this.touch();
      return;
    }
    const event = this.record(stream, 'text', `${chars} chars`);
    this.texts.set(event, { chars, writes: 1, lastAt: now });
  }

  // A step that reports its progress, as a download does: the same event,
  // brought up to date, while it is the stream's latest.
  progress(stream: string, kind: string, detail: string): void {
    const last = this.latest(stream);
    if (last !== undefined && last.kind === kind) {
      if (last.detail === detail) return;
      last.detail = detail;
      last.ms = this.machine.now() - last.at;
      this.touch();
      return;
    }
    this.record(stream, kind, detail);
  }

  latest(stream: string): ActivityEvent | undefined {
    for (let index = this.events.length - 1; index >= 0; index -= 1) {
      const event = this.events[index];
      if (event?.stream === stream) return event;
    }
    return undefined;
  }

  setVoice(voice: string): void {
    if (voice === this.voice) return;
    this.voice = voice;
    this.touch();
  }

  // The model the engine speaks with, and what its probe says of it.
  setReadiness(model: string, readiness: Readiness | null): void {
    if (model === this.model && readiness?.ready === this.readiness?.ready && readiness?.reason === this.readiness?.reason) return;
    this.model = model;
    this.readiness = readiness;
    this.touch();
  }

  // Forgets everything, as when the panel cleared this worker's activity;
  // nothing is written until something happens again.
  clear(): void {
    this.events = [];
    this.changed = false;
  }

  snapshot(): ActivityRecord {
    let workerName = this.worker.id;
    try {
      workerName = this.worker.title();
    } catch {
      // The worker's id stands in for a name it could not give.
    }
    return { workerId: this.worker.id, workerName, model: this.model, readiness: this.readiness, voice: this.voice, updatedAt: this.machine.now(), events: this.events.map((event) => ({ ...event })) };
  }

  // Writes what changed, answers once it is written, and writes nothing more.
  async dispose(): Promise<void> {
    this.closed = true;
    this.stopTimer?.();
    this.stopTimer = null;
    await this.writing;
    await this.write();
  }

  private touch(): void {
    this.changed = true;
    this.schedule();
  }

  private schedule(): void {
    if (this.closed || this.stopTimer !== null || this.writing !== null) return;
    const wait = Math.max(0, this.lastWrite + WRITE_EVERY_MS - this.machine.now());
    this.stopTimer = this.machine.later(wait, () => {
      this.stopTimer = null;
      void this.write();
    });
  }

  // A write that fails is tried again with the next change.
  private async write(): Promise<void> {
    if (!this.changed || this.writing !== null) return;
    this.changed = false;
    this.lastWrite = this.machine.now();
    this.writing = this.put().then((written) => {
      this.writing = null;
      if (!written) this.changed = true;
      else if (this.changed) this.schedule();
    });
    await this.writing;
  }

  private async put(): Promise<boolean> {
    try {
      return (await this.store.putJson({ key: this.key, value: this.snapshot() })).ok;
    } catch {
      return false;
    }
  }
}

// How the Speech activity panel reads a record: which steps were slow, when
// each utterance began, and how its latest utterance went.
export const SLOW = { firstAudioMs: 800, realTimeFactor: 0.5 } as const;

export type Tone = 'slow' | 'failed' | null;

export function toneOf(event: ActivityEvent): Tone {
  if (event.kind === 'error' || event.kind === 'failed') return 'failed';
  if (event.kind === 'underrun') return 'slow';
  if (event.kind === 'first-audio' && (event.ms ?? 0) > SLOW.firstAudioMs) return 'slow';
  if (event.kind === 'rendered' && event.ms !== undefined && (event.audioMs ?? 0) > 0 && event.ms / (event.audioMs ?? 1) > SLOW.realTimeFactor) return 'slow';
  return null;
}

// When each utterance began: its 'opened' event, else the first of its
// events still kept.
export function startsOf(events: readonly ActivityEvent[]): Map<string, number> {
  const starts = new Map<string, number>();
  for (const event of events) {
    if (event.stream === '') continue;
    if (event.kind === 'opened' || !starts.has(event.stream)) starts.set(event.stream, event.at);
  }
  return starts;
}

export interface Summary {
  stream: string;
  firstAudioMs: number | null;
  medianRenderMs: number | null;
  realTimeFactor: number | null;
}

const median = (values: number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] ?? null) : Math.round(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2);
};

// The latest utterance's first audio, and the median of its renders.
export function summaryOf(events: readonly ActivityEvent[]): Summary | null {
  const latest = [...events].reverse().find((event) => event.stream !== '' && event.kind === 'opened')?.stream ?? [...events].reverse().find((event) => event.stream !== '')?.stream;
  if (latest === undefined) return null;
  const own = events.filter((event) => event.stream === latest);
  const rendered = own.filter((event) => event.kind === 'rendered' && event.ms !== undefined);
  const renderMs = rendered.reduce((sum, event) => sum + (event.ms ?? 0), 0);
  const audioMs = rendered.reduce((sum, event) => sum + (event.audioMs ?? 0), 0);
  return {
    stream: latest,
    firstAudioMs: own.find((event) => event.kind === 'first-audio')?.ms ?? null,
    medianRenderMs: median(rendered.map((event) => event.ms ?? 0)),
    realTimeFactor: audioMs > 0 ? Math.round((renderMs / audioMs) * 100) / 100 : null,
  };
}
