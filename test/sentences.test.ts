import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ended, parted, sentencesOf } from '../src/sentences.ts';

const whole = (text: string, ...sentences: string[]): void => assert.deepEqual(sentencesOf(text).sentences, sentences, text);

test('whole sentences are spoken as they arrive, and the rest waits for more text', () => {
  assert.deepEqual(sentencesOf('Hello there. How are'), { sentences: ['Hello there.'], rest: 'How are' });
  assert.deepEqual(sentencesOf('Done! Really? Yes.'), { sentences: ['Done!', 'Really?'], rest: 'Yes.' });
  assert.deepEqual(sentencesOf('First line\nSecond "quoted." Next'), { sentences: ['First line', 'Second "quoted."'], rest: 'Next' });
  assert.deepEqual(sentencesOf('**Done.** (Really.) `Yes.` No'), { sentences: ['**Done.**', '(Really.)', '`Yes.`'], rest: 'No' });
});

test('a sentence is never cut at a comma, a dash, a semicolon or a colon, however long it is', () => {
  const long = `Good news everyone, the build finished — twice; every test passed: all ${'of them, and more, '.repeat(40)}`;
  assert.deepEqual(sentencesOf(long), { sentences: [], rest: long });
  whole('Good news, everyone – it works -- really: yes; it does. ', 'Good news, everyone – it works -- really: yes; it does.');
});

test('a title, an initial, a decimal point, the number of an item or a pause does not end a sentence', () => {
  assert.deepEqual(sentencesOf('Ask Dr. Smith about e.g. the U.S. budget of 3.5 million. Then'), { sentences: ['Ask Dr. Smith about e.g. the U.S. budget of 3.5 million.'], rest: 'Then' });
  assert.deepEqual(sentencesOf('Signed by J. Doe today. And'), { sentences: ['Signed by J. Doe today.'], rest: 'And' });
  whole('1. Open it.\n2. **Close** it.\n- 3. Done. ', '1. Open it.', '2. **Close** it.', '- 3. Done.');
  whole('See No. 5 in fig. 3. The answer is no. Wait... what? ', 'See No. 5 in fig. 3.', 'The answer is no.', 'Wait... what?');
  whole('One, two, etc. and more. One, two, etc. Then ', 'One, two, etc. and more.', 'One, two, etc.');
  assert.deepEqual(sentencesOf('One, two, etc. ').sentences, [], 'what comes next has yet to say');
});

test('text ends a sentence as it stands, or does not', () => {
  for (const text of ['Yes.', 'Really? ', 'He said "go."', '**All done.**', 'The answer is 3.', 'The answer is no.', 'In the U.S.', 'One, two, etc.', 'Wait...']) assert.equal(ended(text), true, text);
  for (const text of ['', 'Yes', 'Well,', 'One thing:', 'It works —', '3.', '- 2.', '**1.**', 'Ask Dr.', 'Signed by J.', 'For instance, e.g.']) assert.equal(ended(text), false, text);
});

test('what is too long is cut between words into even parts, and what is not is left whole', () => {
  assert.deepEqual(parted('aa bb cc dd', 11), ['aa bb cc dd']);
  assert.deepEqual(parted('aa bb cc dd ee ff gg', 10), ['aa bb cc', 'dd ee', 'ff gg']);
  assert.deepEqual(parted('x'.repeat(25), 10).map((part) => part.length), [9, 8, 8]);
  assert.deepEqual(parted('', 10), []);
});
