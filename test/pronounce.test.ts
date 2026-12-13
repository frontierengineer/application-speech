import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Letters } from '../src/letters.ts';
import { Pronunciation } from '../src/pronounce.ts';

// Kokoro's own words for these, as its lexicons have them.
const letters = { b: 'bˈi', c: 'sˈi', d: 'dˈi', e: 'ˈi', f: 'ˈɛf', g: 'ʤˈi', h: 'ˈAʧ', i: 'ˈI', j: 'ʤˈA', k: 'kˈA', l: 'ˈɛl', m: 'ˈɛm', n: 'ˈɛn', o: 'ˈO', p: 'pˈi', q: 'kjˈu', r: 'ˈɑɹ', s: 'ˈɛs', t: 'tˈi', u: 'jˈu', v: 'vˈi', w: 'dˈʌbᵊlju', x: 'ˈɛks', y: 'wˈI', z: 'zˈi' };
const AMERICAN = { ...letters, a: 'A', the: 'ði', to: 'tu', is: 'ɪz', owner: 'ˈOnəɹ', file: 'fˈIl', said: 'sˈɛd', go: 'ɡˌO', deploy: 'dəplˈY', create: 'kɹiˈAt', complete: 'kəmplˈit', mention: 'mˈɛnʧən', box: 'bˈɑks', ship: 'ʃˈɪp', carry: 'kˈæɹi', carrying: 'kˈæɹiɪŋ', store: 'stˈɔɹ', sub: 'sˈʌb', process: 'pɹˈɑsˌɛs', sing: 'sˈɪŋ', singe: 'sˈɪnʤ', firework: 'fˈIəɹwˌɜɹk', work: 'wˈɜɹk', tree: 'tɹˈi', full: 'fˈʊl', screen: 'skɹˈin', fulls: 'fˈʊlz', open: 'ˈOpᵊn', code: 'kˈOd', git: 'ɡˈɪt', hub: 'hˈʌb', that: 'ðæt', id: 'ˈɪd', us: 'ˌʌs', plan: 'plˈæn', frontier: 'fɹˌʌntˈɪɹ' };
const BRITISH = { ...letters, create: 'kɹɪˈAt', store: 'stˈɔː', box: 'bˈɒks' };
const us = new Pronunciation('us', new Map(Object.entries(AMERICAN)));
const gb = new Pronunciation('gb', new Map(Object.entries(BRITISH)));
const says = (word: string, sounds: string): void => assert.equal(us.of(word), sounds, word);

test('a word of the lexicon is said as it has it, in capitals or not, with the marks Kokoro knows around it', () => {
  says('The file: "go" (that) — plan!', 'ðə fˈIl: “ɡˌO” (ðæt) — plˈæn!');
  says('OPEN', 'ˈOpᵊn');
});

test('"the", "a" and "to" are said as they are before the word they come before, and the letter A by its name', () => {
  says('the owner, the file', 'ði ˈOnəɹ, ðə fˈIl');
  says('A file is a plan', 'ɐ fˈIl ɪz ɐ plˈæn');
  says('to open, to go, to "open"', 'tʊ ˈOpᵊn, tə ɡˌO, tʊ “ˈOpᵊn”');
  says('open to.', 'ˈOpᵊn tu.');
  says('that is plan A, go', 'ðæt ɪz plˈæn ˈA, ɡˌO');
});

test('a plural, a tense or a possessive the lexicon leaves out is said from the word it has, not spelled', () => {
  says('deployed', 'dəplˈYd');
  says('created', 'kɹiˈAɾᵻd');
  says('completed', 'kəmplˈiɾᵻd');
  says('mentioned', 'mˈɛnʧənd');
  says('shipped', 'ʃˈɪpt');
  says('carried', 'kˈæɹid');
  says('boxes', 'bˈɑksᵻz');
  says('storing', 'stˈɔɹɪŋ');
  says('singing', 'sˈɪŋɪŋ');
  says('Fireworks', 'fˈIəɹwˌɜɹks');
  says("owner's", 'ˈOnəɹz');
  says("that'll", 'ðætᵊl');
  assert.equal(gb.of('created'), 'kɹɪˈAtɪd');
  assert.equal(gb.of('storing'), 'stˈɔːɹɪŋ');
});

test('a compound of known words is said as one, its first word stressed', () => {
  says('worktree', 'wˈɜɹktɹˌi');
  says('worktrees', 'wˈɜɹktɹˌiz');
  says('fullscreen', 'fˈʊlskɹˌin');
  says('OpenCode', 'ˈOpᵊnkˌOd');
  says('GitHub', 'ɡˈɪthˌʌb');
  says('frontierctl', 'fɹˌʌntˈɪɹkəntɹˌOl');
  says('subprocesses', 'sˈʌbpɹˌɑsˌɛsᵻz');
});

test('a word that only looks like a compound is not said as the words it could be cut into', () => {
  const lexicon = new Map(Object.entries({ ...letters, inter: 'ɪntˈɜɹ', process: 'pɹˈɑsˌɛs', interact: 'ˌɪntəɹˈækt', interfere: 'ˌɪntəɹfˈɪɹ', brad: 'bɹˈæd', ford: 'fˈɔɹd', bradley: 'bɹˈædli', hartford: 'hˈɑɹtfəɹd', oxford: 'ˈɑksfəɹd' }));
  const heard = new Pronunciation('us', lexicon);
  assert.match(heard.of('interprocess'), /ntəɹpɹ/);
  assert.match(heard.of('Bradford'), /^bɹˈædfəɹd$/);
});

test('an initialism is said letter by letter, its last letter stressed, and so are its plural and a word with no vowel', () => {
  says('API', 'ˌApˌiˈI');
  says('HTTP', 'ˌAʧtˌitˌipˈi');
  says('CPU', 'sˌipˌijˈu');
  says('api', 'ˌApˌiˈI');
  says('URLs', 'jˌuˌɑɹˈɛlz');
  says('IDs', 'ˌIdˈiz');
  says('QXZ', 'kjˌuˌɛkszˈi');
  says('tsx', 'tˌiˌɛsˈɛks');
  says('US', 'jˌuˈɛs');
  says('us', 'ˌʌs');
});

test('the names and jargon an agent writes are said as people say them, in either accent', () => {
  says('kubectl', 'kjˈub kəntɹˈOl');
  says('JSON', 'ʤˈAsən');
  says('README', 'ɹˈidmˌi');
  says('Ian', 'ˈiən');
  says('async', 'ˈAsˌɪŋk');
  says('configs', 'kˈɑnfɪɡz');
  assert.equal(gb.of('config'), 'kˈɒnfɪɡ');
  assert.equal(gb.of('todo'), 'tˈuːdˌuː');
  assert.equal(gb.of('stderr'), 'stˈandəd ˈɛɹə');
});

test('a word that is a property of every object is a word like another', () => {
  for (const word of ['constructor', 'toString', 'valueOf']) assert.match(us.of(word), /^[^a-z]*\S+/, word);
});

test('a word no lexicon has is said as the words spelled like it are', () => {
  const lexicon = new Map(Object.entries({ nation: 'nˈAʃən', station: 'stˈAʃən', ration: 'ɹˈæʃən', motion: 'mˈOʃən', rotate: 'ɹˈOtˌAt', potion: 'pˈOʃən', hope: 'hˈOp', phone: 'fˈOn', photo: 'fˈOtO', hone: 'hˈOn', lotion: 'lˈOʃən' }));
  const heard = new Letters(lexicon);
  assert.equal(heard.say('rotion'), 'ɹˈOʃən');
  assert.equal(heard.say('phope'), 'fˈOp');
  assert.equal(heard.say('lotion'), 'lˈOʃən');
  assert.equal(heard.say('lotion', (word) => word === 'lotion'), 'lˈɑʃən', 'it is not told a word it is to say unheard');
  const vowels = new Letters(new Map(Object.entries({ jubilee: 'ʤˈubəlˌi', kay: 'kˈA', kayak: 'kˈIˌæk', kayaker: 'kˈIˌækəɹ', playlist: 'plˈAlˌɪst' })));
  assert.equal(vowels.say('kaylee'), 'kˈAlˌi', 'vowels written together are not all silent');
  assert.match(heard.say('zzuqk'), /ˈʌ/, 'letters no word has together make their usual sounds');
});
