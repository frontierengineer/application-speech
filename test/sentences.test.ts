import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sentencesOf } from '../src/sentences.ts';

test('whole sentences are spoken as they arrive, and the rest waits for more text', () => {
  assert.deepEqual(sentencesOf('Hello there. How are'), { sentences: ['Hello there.'], rest: 'How are' });
  assert.deepEqual(sentencesOf('Done! Really? Yes.'), { sentences: ['Done!', 'Really?'], rest: 'Yes.' });
  assert.deepEqual(sentencesOf('First line\nSecond "quoted." Next'), { sentences: ['First line', 'Second "quoted."'], rest: 'Next' });
});

test('a title, an initial or a decimal point does not end a sentence', () => {
  assert.deepEqual(sentencesOf('Ask Dr. Smith about e.g. the U.S. budget of 3.5 million. Then'), { sentences: ['Ask Dr. Smith about e.g. the U.S. budget of 3.5 million.'], rest: 'Then' });
  assert.deepEqual(sentencesOf('Signed by J. Doe today. And'), { sentences: ['Signed by J. Doe today.'], rest: 'And' });
});

test('text that runs on is cut at its last comma, so it starts speaking before it ends', () => {
  const long = `${'word '.repeat(50)}and then, ${'more '.repeat(20)}`;
  const { sentences, rest } = sentencesOf(long);
  assert.equal(sentences.length, 1);
  assert.equal(sentences[0], `${'word '.repeat(50)}and then,`);
  assert.equal(rest, 'more '.repeat(20));
});
