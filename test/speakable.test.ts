import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardinal, ordinal, speakable, year } from '../src/speakable.ts';

const LEXICON = new Set(['it', 'costs', 'dollars', 'in', 'says', 'frontier', 'engineer', 'the', 'build', 'took', 'on', 'git', 'hub', 'version', 'is', 'out', 'see', 'for', 'more', 'state', 'of', 'art', 'pages', 'cafe', "don't", 'call', 'me', 'at', 'and', 'we', 'grew', 'from', 'to', 'people', 'by', 'deck', 'rows', "worker's", 'run', 'runs', 'a', 'minus', "o'clock", 'node', 'degree', 'celsius', 'version', 'nine', 'thirty', 'oh', 'five', 'eleven']);
const known = (word: string): boolean => LEXICON.has(word);

test('numbers are said as words: cardinals, years, ordinals and decades', () => {
  assert.equal(cardinal(0), 'zero');
  assert.equal(cardinal(42), 'forty two');
  assert.equal(cardinal(1_234_567), 'one million two hundred thirty four thousand five hundred sixty seven');
  assert.equal(cardinal(1_000_000_000), 'one billion');
  assert.equal(year(1984), 'nineteen eighty four');
  assert.equal(year(1905), 'nineteen oh five');
  assert.equal(year(1900), 'nineteen hundred');
  assert.equal(year(2006), 'two thousand six');
  assert.equal(year(2026), 'twenty twenty six');
  assert.equal(ordinal(1), 'first');
  assert.equal(ordinal(22), 'twenty second');
  assert.equal(ordinal(40), 'fortieth');
  assert.equal(ordinal(100), 'one hundredth');
});

test('text is said in words the lexicon knows: money, percentages, versions, ranges, years and amounts', () => {
  assert.equal(speakable('It costs $42.50 in 2026, says Frontierengineer.', known), 'It costs forty two dollars and fifty cents in twenty twenty six, says frontier engineer.');
  assert.equal(speakable('The build took 99.5% on 3 of 4 rows.', known), 'The build took ninety nine point five percent on three of four rows.');
  assert.equal(speakable('Version 2.0.3 is out.', known), 'Version two point zero point three is out.');
  assert.equal(speakable('We grew from 1,200 to 15,000 people in the 1990s, by 3-5 the 21st.', known), 'We grew from one thousand two hundred to fifteen thousand people in the nineteen nineties, by three to five the twenty first.');
  assert.equal(speakable('It costs $1 and -4 dollars, call 007.', known), 'It costs one dollar and minus four dollars, call zero zero seven.');
  assert.equal(speakable('Run it at 9:30, 9:05 and 11:00 on node-7, version v2.0, at 10°C.', known), "Run it at nine thirty, nine oh five and eleven o'clock on node seven, version version two point zero, at ten degree Celsius.");
});

test('a word the lexicon does not know is split into words it does, spelled when it is an acronym or unsplittable, and a link is a link', () => {
  assert.equal(speakable('GitHub Pages is state-of-the-art.', known), 'Git Hub Pages is state of the art.');
  assert.equal(speakable('The API is on the CPU.', known), 'The a p i is on the c p u.');
  assert.equal(speakable("See https://example.com/a?b=c for more, don't call me at Café.", known), "See a link for more, don't call me at Cafe.");
  assert.equal(speakable("The worker's deck runs zxq.", known), "The worker's deck runs z x q.");
  assert.equal(speakable("The deck's build is the node's, the rows' and the run's.", known), 'The deck build is the node, the rows and the runs.');
  assert.equal(speakable('**The** `build` & run 🚀 # deck', known), 'The build and run deck');
});
