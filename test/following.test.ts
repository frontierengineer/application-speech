import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Methods, Result } from '../../application';
import { registration } from '../host.ts';
import { Following, HELD, type Heard, WAIT_MS } from '../src/following.ts';
import { BANDS } from '../src/levels.ts';
import { reporting } from '../src/reporting.ts';

const taken: Result = { ok: true, value: undefined };
const settled = () => new Promise((done) => { setImmediate(done); });
const frames = (id: string, from: number, count: number, last = false) => ({ id, fromMs: from * 40, loudness: Array(count).fill(0.5), bands: Array.from({ length: count }, () => Array(BANDS).fill(0.25)), last });
const counts = (heard: Heard[]) => heard.map(({ fromMs, loudness, last }) => [fromMs, loudness.length, last]);

async function follower(following: Following, id: string) {
  const heard: Heard[] = [];
  const state = { heard, ended: 0, leave: () => {} };
  const answer = await following.follow(id, async (message) => { heard.push(message); return taken; }, () => { state.ended += 1; });
  assert.ok(typeof answer === 'function', JSON.stringify(answer));
  state.leave = answer;
  return state;
}

test('a follower has an utterance from its start however late it comes, each frame once and in order, and ends after the last', async () => {
  const following = new Following();
  following.report(frames('said-1', 0, 0));
  const early = await follower(following, 'said-1');
  following.report(frames('said-1', 0, 10));
  following.report(frames('said-1', 10, 5));
  const late = await follower(following, 'said-1');
  following.report(frames('said-1', 15, 1, true));
  await settled();
  assert.deepEqual(counts(early.heard), [[0, 0, false], [0, 10, false], [400, 5, false], [600, 1, true]]);
  assert.deepEqual(counts(late.heard), [[0, 15, false], [600, 1, true]]);
  const after = await follower(following, 'said-1');
  await settled();
  assert.deepEqual(counts(after.heard), [[0, 16, true]], 'what is spoken is followed while it is still heard, though its synthesizer is done');
  assert.deepEqual([early.ended, late.ended, after.ended], [1, 1, 1]);
  assert.equal(after.heard[0]?.frameMs, 40);
});

test('one who leaves hears no more, and one who is slow keeps nobody else waiting', async () => {
  const following = new Following();
  following.report(frames('said-1', 0, 1));
  const gone = await follower(following, 'said-1');
  gone.leave();
  const slow: number[] = [];
  await following.follow('said-1', (heard) => { slow.push(heard.fromMs); return new Promise<Result>(() => {}); }, () => {});
  const quick = await follower(following, 'said-1');
  following.report(frames('said-1', 1, 1));
  following.report(frames('said-1', 2, 1));
  await settled();
  assert.deepEqual([gone.heard.length, slow, quick.heard.map((heard) => heard.fromMs)], [1, [0], [0, 40, 80]]);
});

test('an utterance asked for a moment before its engine reports it is waited for, and one nobody speaks is Unavailable', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const following = new Following();
  const asked = follower(following, 'said-1');
  following.report(frames('said-1', 0, 2));
  assert.deepEqual(counts((await asked).heard), [[0, 2, false]]);
  const nobody = following.follow('said-2', async () => taken, () => {});
  t.mock.timers.tick(WAIT_MS);
  const answer = await nobody;
  assert.ok(typeof answer !== 'function' && 'unavailable' in answer);
  assert.match(answer.message, /has not lately/);
});

test('only so many utterances are held, the one longest without a report going first, its followers told it ended', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const following = new Following();
  following.report(frames('first', 0, 1));
  following.report(frames('second', 0, 1));
  const first = await follower(following, 'first');
  const second = await follower(following, 'second');
  following.report(frames('first', 1, 1));
  for (let other = 0; other < HELD - 1; other += 1) following.report(frames(`other-${other}`, 0, 1));
  assert.deepEqual([first.ended, second.ended], [0, 1]);
});

test('the methods refuse what they cannot take, naming the field', async () => {
  const refusal = (changed: Record<string, unknown>) => (new Following().report({ ...frames('said-1', 0, 2), ...changed }) as { field?: string }).field;
  assert.deepEqual([refusal({ id: '' }), refusal({ loudness: [2, 0] }), refusal({ bands: [[0.1], [0.1]] }), refusal({ bands: [] }), refusal({ fromMs: 40 }), refusal({})], ['id', 'loudness', 'bands', 'bands', 'fromMs', undefined]);
  const following = new Following();
  following.report(frames('said-1', 0, 1, true));
  assert.equal((following.report(frames('said-1', 1, 1)) as { message?: string }).message, 'the utterance has had its last levels.');

  const methods = registration.methods;
  const context = { subscription: { publish: async () => taken, end() {}, onEnd: () => ({ unsubscribe() {} }) } } as never;
  assert.deepEqual(await methods['report-levels'].call(context, frames('said-1', 0, 1)), {});
  assert.equal(await methods['follow-levels'].subscribe(context, { id: 'said-1' }), undefined);
  assert.equal(((await methods['follow-levels'].subscribe(context, {})) as { field?: string }).field, 'id');
});

test('an engine reports what came while the host was busy in one call, stops once the host refuses, and reports nothing where utterances have no id', async () => {
  const calls: { fromMs: number; count: number; last: boolean }[] = [];
  let answer: () => void = () => {};
  let ok = true;
  const methods = { call: (_application: string, _method: string, { fromMs, loudness, last }: { fromMs: number; loudness: number[]; last: boolean }) => {
    calls.push({ fromMs, count: loudness.length, last });
    return new Promise((done) => { answer = () => done(ok ? { ok: true, value: {} } : { ok: false, message: 'no', retriable: false }); });
  } } as unknown as Methods;
  const spoken = reporting(methods, 'speech', 'said-1', 24000);
  spoken.add(new Float32Array(960 * 3));
  spoken.add(new Float32Array(960 * 2 + 10));
  answer();
  await settled();
  spoken.end();
  answer();
  await settled();
  answer();
  await settled();
  assert.deepEqual(calls, [{ fromMs: 0, count: 0, last: false }, { fromMs: 0, count: 5, last: false }, { fromMs: 200, count: 1, last: true }]);

  ok = false;
  const refused = reporting(methods, 'speech', 'said-2', 24000);
  answer();
  await settled();
  refused.add(new Float32Array(960));
  refused.end();
  const before = calls.length;
  reporting(methods, 'speech', undefined, 24000).add(new Float32Array(960));
  await settled();
  assert.equal(calls.length, before);
});
