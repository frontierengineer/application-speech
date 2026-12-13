import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Result } from '../../application';
import { Activity, activityKey, KEPT_EVENTS, type ActivityRecord, recordOf, startsOf, summaryOf, toneOf } from '../src/activity.ts';
import { fakeStore, harness, WORKER } from './harness.ts';

// A worker whose time moves only when a test moves it.
function clocked() {
  let now = 1_000_000;
  const timers: { at: number; fn: () => void; live: boolean }[] = [];
  const machine = {
    ...harness().machine,
    now: () => now,
    later: (ms: number, fn: () => void) => {
      const timer = { at: now + ms, fn, live: true };
      timers.push(timer);
      return () => { timer.live = false; };
    },
  };
  const settle = () => new Promise((resolve) => { setImmediate(resolve); });
  const advance = async (ms: number): Promise<void> => {
    const until = now + ms;
    for (;;) {
      const due = timers.filter((timer) => timer.live && timer.at <= until).sort((a, b) => a.at - b.at)[0];
      if (due === undefined) break;
      now = Math.max(now, due.at);
      due.live = false;
      due.fn();
      await settle();
    }
    now = until;
    await settle();
  };
  return { machine, advance, settle };
}

test('events are kept in order, the last 300, and each worker writes under its own key', () => {
  const { machine } = clocked();
  const activity = new Activity(fakeStore(), machine, WORKER);
  for (let index = 0; index < KEPT_EVENTS + 20; index += 1) activity.record('abc12', 'queued', `piece ${index}`);
  const { events, workerId, workerName } = activity.snapshot();
  assert.equal(events.length, KEPT_EVENTS);
  assert.equal(events[0]?.detail, 'piece 20');
  assert.equal(events.at(-1)?.detail, `piece ${KEPT_EVENTS + 19}`);
  assert.deepEqual([workerId, workerName], ['worker-1', 'Test worker']);
  assert.equal(activity.key, 'activity/worker-1');
  assert.equal(activityKey('host:7/a b'), 'activity/host_7_a_b');
});

test('small writes within 100 ms of each other are one text event, and a download is one event brought up to date', async () => {
  const { machine, advance } = clocked();
  const activity = new Activity(fakeStore(), machine, WORKER);
  activity.received('s1', 5);
  await advance(40);
  activity.received('s1', 3);
  await advance(90);
  activity.received('s1', 2);
  await advance(150);
  activity.received('s1', 4);
  activity.record('s1', 'queued', 'piece 1');
  activity.received('s1', 1);
  activity.progress('', 'downloading', '1 of 155 MB');
  await advance(500);
  activity.progress('', 'downloading', '80 of 155 MB');
  const events = activity.snapshot().events;
  assert.deepEqual(events.map(({ stream, kind, detail, ms }) => ({ stream, kind, detail, ms })), [
    { stream: 's1', kind: 'text', detail: '10 chars in 3 writes', ms: 130 },
    { stream: 's1', kind: 'text', detail: '4 chars', ms: undefined },
    { stream: 's1', kind: 'queued', detail: 'piece 1', ms: undefined },
    { stream: 's1', kind: 'text', detail: '1 chars', ms: undefined },
    { stream: '', kind: 'downloading', detail: '80 of 155 MB', ms: 500 },
  ]);
});

test('the store is written at most every 250 ms, only once something changed, and a write that fails is made with the next change', async () => {
  const { machine, advance } = clocked();
  const store = fakeStore();
  const activity = new Activity(store, machine, WORKER);
  activity.setVoice('af_heart');
  activity.record('', 'preparing', 'Getting Kokoro ready on this worker.');
  await advance(0);
  assert.equal(store.writes.length, 1);
  for (let step = 0; step < 10; step += 1) {
    activity.record('s1', 'published', `chunk ${step}`);
    await advance(50);
  }
  assert.equal(store.writes.length, 3, 'two more writes in 500 ms');
  await advance(1000);
  assert.equal(store.writes.length, 3, 'nothing changed, nothing written');
  const written = store.values.get('activity/worker-1') as ActivityRecord;
  assert.equal(written.voice, 'af_heart');
  assert.equal(written.events.length, 11);
  assert.equal(written.events.at(-1)?.detail, 'chunk 9');

  const refusing = { putJson: async (): Promise<Result> => ({ ok: false, message: 'offline', retriable: true }) };
  const failing = new Activity(refusing, machine, WORKER);
  let tries = 0;
  refusing.putJson = async () => { tries += 1; return { ok: false, message: 'offline', retriable: true }; };
  failing.record('', 'ready', 'Kokoro loaded');
  await advance(1000);
  assert.equal(tries, 1);
  failing.record('', 'settings', 'speed 1.2');
  await advance(1000);
  assert.equal(tries, 2);
  const throwing = new Activity({ putJson: () => { throw new Error('store gone'); } }, machine, WORKER);
  throwing.record('', 'ready', 'Kokoro loaded');
  await advance(1000);
  await throwing.dispose();
});

test('cleared, nothing is written until something happens again; disposed, what changed is written at once', async () => {
  const { machine, advance } = clocked();
  const store = fakeStore();
  const activity = new Activity(store, machine, WORKER);
  activity.record('', 'ready', 'Kokoro loaded');
  await advance(300);
  assert.equal(store.writes.length, 1);
  activity.record('', 'settings', 'speed 1.2');
  activity.clear();
  await advance(300);
  assert.equal(store.writes.length, 1);
  activity.record('x', 'opened', 'Heart');
  await activity.dispose();
  assert.equal(store.writes.length, 2);
  assert.deepEqual((store.writes[1]?.value as ActivityRecord).events.map((event) => event.kind), ['opened']);
});

test('the record says which model the engine has and what its probe says of it, written once that changes; disposed, even while a write is under way, the last of it is written and nothing after', async () => {
  const { machine, advance, settle } = clocked();
  const store = fakeStore();
  const activity = new Activity(store, machine, WORKER);
  activity.setReadiness('kokoro-v1.0', { ready: false, reason: 'Downloading Kokoro v1.0 to this worker: 3 of 366 MB.' });
  await advance(0);
  assert.deepEqual(recordOf(store.values.get('activity/worker-1')), activity.snapshot());
  activity.setReadiness('kokoro-v1.0', { ready: false, reason: 'Downloading Kokoro v1.0 to this worker: 3 of 366 MB.' });
  await advance(300);
  assert.equal(store.writes.length, 1, 'the same readiness again changes nothing');

  const putJson = store.putJson;
  let taken: () => void = () => undefined;
  store.putJson = async (options) => {
    await new Promise<void>((done) => { taken = done; });
    return putJson(options);
  };
  activity.setReadiness('kokoro-v1.0', { ready: true, reason: '' });
  await advance(0);
  activity.setReadiness('kokoro-v1.0', null);
  const disposing = activity.dispose();
  taken();
  store.putJson = putJson;
  await disposing;
  assert.deepEqual(store.writes.slice(1).map(({ value }) => (value as ActivityRecord).readiness), [{ ready: true, reason: '' }, null]);
  activity.record('', 'ready', 'too late');
  await advance(1000);
  await settle();
  assert.equal(store.writes.length, 3);

  assert.equal(recordOf(null), null);
  assert.equal(recordOf({ events: [] }), null);
  assert.deepEqual(recordOf({ workerId: 'w', events: [], readiness: 'ready' }), { workerId: 'w', workerName: 'w', model: '', readiness: null, voice: '', updatedAt: 0, events: [] });
});

test('the panel reads a record: slow steps and failures stand out, each utterance starts at its opening, and the latest is summed up', () => {
  const event = (at: number, stream: string, kind: string, extra: { ms?: number; audioMs?: number } = {}) => ({ at, stream, kind, detail: kind, ...extra });
  assert.equal(toneOf(event(0, 'a', 'first-audio', { ms: 800 })), null);
  assert.equal(toneOf(event(0, 'a', 'first-audio', { ms: 801 })), 'slow');
  assert.equal(toneOf(event(0, 'a', 'rendered', { ms: 500, audioMs: 1000 })), null);
  assert.equal(toneOf(event(0, 'a', 'rendered', { ms: 501, audioMs: 1000 })), 'slow');
  assert.equal(toneOf(event(0, 'a', 'underrun', { ms: 20 })), 'slow');
  assert.equal(toneOf(event(0, '', 'failed')), 'failed');
  assert.equal(toneOf(event(0, 'a', 'error')), 'failed');
  assert.equal(toneOf(event(0, 'a', 'published', { ms: 5000 })), null);

  const events = [
    event(10, 'old', 'rendered', { ms: 900, audioMs: 1000 }),
    event(20, '', 'ready', { ms: 3000 }),
    event(100, 'new', 'opened'),
    event(150, 'new', 'text'),
    event(400, 'new', 'rendered', { ms: 250, audioMs: 1000 }),
    event(420, 'new', 'first-audio', { ms: 270 }),
    event(900, 'new', 'rendered', { ms: 700, audioMs: 2000 }),
    event(1500, 'new', 'rendered', { ms: 400, audioMs: 1000 }),
  ];
  assert.deepEqual([...startsOf(events)], [['old', 10], ['new', 100]]);
  assert.deepEqual(summaryOf(events), { stream: 'new', firstAudioMs: 270, medianRenderMs: 400, realTimeFactor: 0.34 });
  assert.deepEqual(summaryOf(events.slice(0, 2)), { stream: 'old', firstAudioMs: null, medianRenderMs: 900, realTimeFactor: 0.9 });
  assert.equal(summaryOf([event(20, '', 'ready')]), null);
});
