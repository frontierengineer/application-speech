import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstPhraseOf, sentencesOf } from '../src/sentences.ts';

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

test('the first phrase is cut at its first comma after two words, so an utterance starts speaking sooner', () => {
  assert.deepEqual(firstPhraseOf('Good news everyone, the build finished and every test passed. Then', false), { phrase: 'Good news everyone,', rest: 'the build finished and every test passed. Then' });
  assert.deepEqual(firstPhraseOf('Well, that worked. Next', false), { phrase: 'Well, that worked.', rest: 'Next' });
  assert.deepEqual(firstPhraseOf('After that; we go', false), { phrase: 'After that;', rest: 'we go' });
  assert.deepEqual(firstPhraseOf('It cost 1,200 dollars,', false), null);
  assert.deepEqual(firstPhraseOf('It cost 1,200 dollars, ', false), { phrase: 'It cost 1,200 dollars,', rest: '' });
});

test('a long first sentence with no early comma is cut after six words, a short one is spoken whole, and text still coming waits', () => {
  const long = 'The build finished on the second worker and every test passed.';
  assert.deepEqual(firstPhraseOf(`${long} Next`, false), { phrase: 'The build finished on the second', rest: 'worker and every test passed. Next' });
  assert.deepEqual(firstPhraseOf('The build finished on the second worker and', false), null);
  assert.deepEqual(firstPhraseOf('The build finished on the second worker and every ', false), { phrase: 'The build finished on the second', rest: 'worker and every ' });
  assert.deepEqual(firstPhraseOf('The build finished on the second worker today. And', false), { phrase: 'The build finished on the second worker today.', rest: 'And' });
  assert.deepEqual(firstPhraseOf('Hello there. How are', false), { phrase: 'Hello there.', rest: 'How are' });
  assert.deepEqual(firstPhraseOf('Hello there', false), null);
  assert.deepEqual(firstPhraseOf('Hello there', true), { phrase: 'Hello there', rest: '' });
  assert.deepEqual(firstPhraseOf('One two three four five six seven eight nine', true), { phrase: 'One two three four five six', rest: 'seven eight nine' });
});
