import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type Place, Turns } from '../src/turns.ts';

// Turns on a clock of their own: a sentence takes 10 ms for each of its sounds,
// and each has `audio` ms of it, unless a test says otherwise.
function stage() {
  let now = 0;
  const turns = new Turns(() => now);
  const spoken: string[] = [];
  const running: (() => void)[] = [];
  const say = (name: string, place: Place, sounds: number, audio: number): Promise<void> => turns.run(place, sounds, () => new Promise((done) => {
    spoken.push(name);
    running.push(() => {
      now += sounds * 10;
      place.runsOutAt = Math.max(now, place.runsOutAt ?? now) + audio;
      done(true);
    });
  }));
  // Ends what is being spoken.
  const end = async (): Promise<void> => {
    running.shift()?.();
    await new Promise((resolve) => { setImmediate(resolve); });
  };
  const endAll = async (): Promise<void> => { while (running.length > 0) await end(); };
  return { turns, spoken, say, end, endAll };
}

test('a reply begun after a long one is heard as soon as the long one has audio to spare', async () => {
  const { turns, spoken, say, endAll } = stage();
  const [long, short] = [turns.place(), turns.place()];
  for (let at = 1; at <= 5; at++) void say(`long ${at}`, long, 50, 2000);
  for (let at = 1; at <= 2; at++) void say(`short ${at}`, short, 50, 2000);
  await endAll();
  assert.deepEqual(spoken, ['long 1', 'short 1', 'long 2', 'short 2', 'long 3', 'long 4', 'long 5']);
});

test('where Kokoro is too slow for both, the reply that began first is kept going and the other waits', async () => {
  const { turns, spoken, say, endAll } = stage();
  const [first, second] = [turns.place(), turns.place()];
  for (let at = 1; at <= 3; at++) void say(`first ${at}`, first, 50, 600);
  for (let at = 1; at <= 2; at++) void say(`second ${at}`, second, 50, 600);
  await endAll();
  assert.deepEqual(spoken, ['first 1', 'first 2', 'first 3', 'second 1', 'second 2']);
});

test('replies asked for together begin in the order they were opened, whichever is given text first', async () => {
  const { turns, spoken, say, endAll } = stage();
  const [first, second, third] = [turns.place(), turns.place(), turns.place()];
  void say('third', third, 50, 5000);
  void say('second', second, 50, 5000);
  void say('first', first, 50, 5000);
  await endAll();
  assert.deepEqual(spoken, ['third', 'first', 'second']);
});

test('what waits of an utterance given up is never spoken, and is answered at once', async () => {
  const { turns, spoken, say, end, endAll } = stage();
  const [mine, yours] = [turns.place(), turns.place()];
  void say('mine 1', mine, 50, 600);
  const waiting = [say('mine 2', mine, 50, 600), say('mine 3', mine, 50, 600)];
  void say('yours', yours, 50, 600);
  turns.giveUp(mine);
  await Promise.all(waiting);
  await end();
  await endAll();
  assert.deepEqual(spoken, ['mine 1', 'yours']);
});
