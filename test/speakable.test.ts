import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardinal, ordinal, speakable, year } from '../src/speakable.ts';

const says = (text: string, said: string): void => assert.equal(speakable(text), said);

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

test('money, percentages, versions, ranges, years, dates, times and amounts are said as words', () => {
  says('It costs $42.50 in 2026, says Frontierengineer.', 'It costs forty two dollars and fifty cents in twenty twenty six, says Frontierengineer.');
  says('The build took 99.5% on 3 of 4 rows.', 'The build took ninety nine point five percent on three of four rows.');
  says('Version 2.0.3 is out, and version v2.1.', 'Version two point zero point three is out, and version two point one.');
  says('We grew from 1,200 to 15,000 people in the 1990s, by 3-5 the 21st.', 'We grew from one thousand two hundred to fifteen thousand people in the nineteen nineties, by three to five the twenty first.');
  says('It costs $1 and -4 dollars, call 007.', 'It costs one dollar and minus four dollars, call zero zero seven.');
  says('Run it at 9:30, 9:05am and 11:00 on node-7, at 10°C.', "Run it at nine thirty, nine oh five A M and eleven o'clock on node seven, at ten degrees Celsius.");
  says('On 2026-12-13 it had $5M, 200K users and 7B weights.', 'On December thirteenth, twenty twenty six it had five million dollars, two hundred thousand users and seven billion weights.');
});

test('a unit after a number is said whole, of one or of more, and a decade is no length of time', () => {
  says('It took 300 ms, 1 s, 5s and 0.1 s.', 'It took three hundred milliseconds, one second, five seconds and zero point one seconds.');
  says('2.6GB at 24 kHz, 12px', 'two point six gigabytes at twenty four kilohertz, twelve pixels');
  says("In the 80s, or the '90s, with a 30s limit", "In the eighties, or the ' nineties, with a thirty seconds limit");
});

test('a number within a name is said, where Kokoro would leave it out', () => {
  says('int8, fp32, utf-8, 3D, 10x and k8s', 'int eight, fp thirty two, utf eight, three D, ten x and kubernetes');
  says('Commit 9e6424d1c shipped.', 'Commit nine E six four two four D shipped.');
});

test('a file, a path and a call are said, the dot in a name as "dot", and a link is a link', () => {
  says('Open src/speakable.ts, package.json and .env.', 'Open src speakable dot ts, package dot json and dot env.');
  says("See https://example.com/a?b=c, or www.x.org. Don't call me at Café.", "See a link, or a link. Don't call me at Cafe.");
  says('Call store.getJson() -> it answers.', 'Call store dot getJson to it answers.');
  says('It is done.Then we go.', 'It is done. Then we go.');
});

test('an abbreviation is said as what it is short for, its dot no end of a sentence', () => {
  says('Dr. Smith, e.g. No. 5 vs. St. John, i.e. fig. 3, etc. and more.', 'Dr Smith, for example number five vs Saint John, that is figure three, etc and more.');
  says('The U.S. budget of the U.S.', 'The US budget of the US.');
});

test('the marks Kokoro makes a pause or a tune of stay, a dash as one, and Markdown and symbols go', () => {
  says('Well — it works -- "really" (yes); so: go…', 'Well — it works — "really" (yes); so: go…');
  says('state-of-the-art - and - more', 'state of the art — and — more');
  says('**The** `build` & run 🚀 # deck', 'The build and run deck');
  says('- item one\n* item two', 'item one item two');
});
