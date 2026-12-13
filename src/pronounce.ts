import { Letters } from './letters.ts';
import { LETTERED, LETTERED_CAPITALS, SAID } from './said.ts';
import type { Accent } from './voices.ts';

// Kokoro is given sounds, not letters. This turns speakable text into them:
// each word as it is said in src/said.ts, else as its accent's lexicon has
// it, else worked out, as the lexicon leaves out most plurals and tenses of
// the words it has, as "deployed" and "repos", beside names and jargon. Only
// an initialism, as "API" is, is said letter by letter. The marks Kokoro
// knows stay where they are, for the pauses and the tune they give.

const WORD_NEXT = /^[“(]?[ˈˌ\p{L}]/u;
const VOWEL_NEXT = /^[“(]?[ˈˌ]?[əæaAɑᵊɔɛɪɒiᵻɜIOQuYʌʊWɐ]/;
const VOWEL_LAST = /[əæaAɑɔɛɪɒiᵻɜIOQuYʌʊWɹː]$/;

// The shortest words a compound is made of, beside these shorter ones.
const PIECE = 4;
const SHORT_PIECES = new Set('air app bar bid box bug bus car cat ctl day dev dot end eye fan fix git gun hub ice ink jet job key kit lab law log map max net new non off oil one our out own pad pay pen pin pod pop pre pro raw red run sea set sky sub sum sun tab tag tap tax tie tip top two use van way web win'.split(' '));
const PIECES = 3;
// What no compound ends in, as "pluggable" is not "plug gable", nor is a name
// said as its parts are: "Bradford" is not "brad ford". And what none begins
// with, as "interprocess" is not "inter process", nor "reindex" "rein dex".
const ENDING = /(?:able|ably|ability|less|ness|ment|ally|fully|fied|ology|ling|lier|nate|land|ford|mouth|shire|i[sz](?:e|ed|er|es|ing))$/;
const BEGINNING = /^(?:anti|hypo|idem|inter|peri|rein|semi)/;
// Capitals no longer than this that are no word are an initialism.
const INITIALS = 5;

// An American sound as a British voice of Kokoro has it.
const british = (said: string): string =>
  said.replace(/ɜɹ/g, 'ɜː').replace(/ɑɹ(?![əæɑɔɛɪiᵻIOuʌʊ])/g, 'ɑː').replace(/ɔɹ|ɔ(?!ː)/g, 'ɔː').replace(/əɹ(?![ˈˌəæɑɔɛɪiᵻIOuʌʊ])/g, 'ə')
    .replace(/ɑ(?!ː)/g, 'ɒ').replace(/i/g, 'iː').replace(/u/g, 'uː').replace(/O/g, 'Q').replace(/æ/g, 'a').replace(/ɾ/g, 't').replace(/ᵻ/g, 'ɪ');

// Words said as one: the first bears the main stress, and a sound two of them
// meet at is said once.
const compound = (said: readonly string[]): string => {
  const whole = said.map((each, index) => (index === 0 ? each : each.replaceAll('ˈ', 'ˌ'))).join('').replace(/([bdfɡklmnpɹstvz])\1/g, '$1');
  return whole.includes('ˈ') ? whole : whole.replace('ˌ', 'ˈ');
};

export class Pronunciation {
  private readonly accent: Accent;
  private readonly lexicon: ReadonlyMap<string, string>;
  private letters: Letters | null = null;
  private readonly worked = new Map<string, string>();

  // lexicon has each word in lower case and its sounds, as Kokoro writes them.
  constructor(accent: Accent, lexicon: ReadonlyMap<string, string>) {
    this.accent = accent;
    this.lexicon = lexicon;
  }

  // The sounds of text that speakable() made.
  of(text: string): string {
    const parts = text.match(/[A-Za-z][A-Za-z']*|'[A-Za-z][A-Za-z']*|\s+|[^\sA-Za-z]/g) ?? [];
    let said = '';
    // Last to first, as "the" and "a" follow the word after them.
    for (let at = parts.length - 1; at >= 0; at -= 1) {
      const part = parts[at] ?? '';
      if (/^\s/.test(part)) said = ` ${said}`;
      else if (/[A-Za-z]/.test(part)) said = `${this.inPlace(part, at === 0 || /[.!?:;—“(…]/.test(parts.slice(Math.max(0, at - 2), at).join('')), said.trimStart())}${said}`;
      else if (part === '"') said = `${at === 0 || /^[\s(—]/.test(parts[at - 1] ?? '') ? '“' : '”'}${said}`;
      else if (/^[.,!?;:…—“”()]$/.test(part)) said = `${part}${said}`;
    }
    return said.replace(/ +(?=[.,!?;:…])/g, '').replace(/ {2,}/g, ' ').trim();
  }

  // "a", "an", "the" and "to" are said less fully with a word after them.
  private inPlace(word: string, first: boolean, after: string): string {
    const beforeVowel = VOWEL_NEXT.test(after);
    if (WORD_NEXT.test(after)) {
      if (word === 'a' || (word === 'A' && first)) return 'ɐ';
      if (/^an$/i.test(word)) return this.accent === 'us' ? 'ɐn' : 'ən';
      if (/^the$/i.test(word)) return beforeVowel ? 'ði' : 'ðə';
      if (/^to$/i.test(word)) return beforeVowel ? 'tʊ' : 'tə';
    }
    if (word === 'A') return 'ˈA';
    return this.word(word);
  }

  // The sounds of one word, as it is said alone.
  word(word: string): string {
    const worked = this.worked.get(word);
    if (worked !== undefined) return worked;
    const said = this.known(word) ?? this.work(word);
    this.worked.set(word, said);
    return said;
  }

  // As it is set down: its own way, by its letters or as the lexicon has it.
  private known(word: string): string | null {
    const lower = word.toLowerCase();
    const own = SAID.get(lower);
    if (own !== undefined) return this.accent === 'us' ? own : british(own);
    if (LETTERED.has(lower) || LETTERED_CAPITALS.has(word)) return this.spelled(lower);
    const lettered = /^(.+?)(?:'?s)$/.exec(word)?.[1];
    if (lettered !== undefined && (LETTERED.has(lettered.toLowerCase()) || LETTERED_CAPITALS.has(lettered) || (/^[A-Z]{2,5}$/.test(lettered) && word.endsWith('s') && !this.lexicon.has(lower)))) return this.plural(this.known(lettered) ?? this.spelled(lettered.toLowerCase()));
    return this.lexicon.get(lower) ?? null;
  }

  private work(word: string): string {
    const bare = word.replace(/^'+|'+$/g, '');
    if (bare !== word) return bare === '' ? '' : this.word(bare);
    const contracted = /^(.+)'(ll|d|ve|re|m)$/i.exec(word);
    if (contracted !== null) return `${this.word(contracted[1] ?? '')}${this.contraction((contracted[2] ?? '').toLowerCase(), this.word(contracted[1] ?? ''))}`;
    const owner = /^(.+)'s$/i.exec(word)?.[1];
    if (owner !== undefined) return this.plural(this.word(owner));
    if (word.includes("'")) return this.word(word.replaceAll("'", ''));
    const lower = word.toLowerCase();
    const inflected = this.inflected(lower, (stem) => this.known(stem));
    if (inflected !== null) return inflected;
    if (/^[A-Z]+$/.test(word) && word.length <= INITIALS) return this.spelled(lower);
    const parts = word.match(/[A-Z]{2,}s(?![a-z])|[A-Z]+(?![a-z])|[A-Z]?[a-z]+/g) ?? [];
    if (parts.length === 2) return compound(parts.map((part) => this.word(part)));
    if (parts.length > 2) return parts.map((part) => this.word(part)).join(' ');
    const pieces = this.inflected(lower, (stem) => this.pieces(stem)) ?? this.pieces(lower);
    if (pieces !== null) return pieces;
    if (lower.length <= 2 || !/[aeiouy]/.test(lower)) return this.spelled(lower);
    this.letters ??= new Letters(this.lexicon);
    const initials = this.initials(lower, this.letters);
    return initials > 0 ? compound([this.spelled(lower.slice(0, initials)), this.word(lower.slice(initials))]) : this.letters.say(lower);
  }

  // How many letters before a known word are said by their names, as no word
  // begins as they do: "xterm" is "X term", and "tsconfig" "T S config".
  private initials(word: string, letters: Letters): number {
    const most = /^[^aeiouy]*/.exec(word)?.[0].length ?? 0;
    for (let count = 1; count <= Math.min(most, 3); count += 1) {
      const rest = word.slice(count);
      if (rest.length >= PIECE && !letters.begins(word.slice(0, count + 1)) && this.known(rest) !== null) return count;
    }
    return 0;
  }

  // Letter by letter, the last of them stressed, as an initialism is said.
  private spelled(word: string): string {
    const names = [...word].map((letter) => (letter === 'a' ? 'ˈA' : this.lexicon.get(letter) ?? '').replaceAll('ˈ', 'ˌ'));
    const last = names.pop() ?? '';
    return `${names.join('')}${last.replace('ˌ', 'ˈ')}`;
  }

  // The sounds of a plural or a tense of a word told how to say; null when it
  // is none.
  private inflected(word: string, told: (stem: string) => string | null): string | null {
    const stem = (...stems: string[]): string | null => {
      for (const each of stems) {
        const said = each.length >= 3 ? told(each) : null;
        if (said !== null) return said;
      }
      return null;
    };
    if (/[^s]s$/.test(word)) {
      // "processes" is of "process", but "caches" of "cache".
      const shorter = word.endsWith('ies') ? [`${word.slice(0, -3)}y`] : word.endsWith('es') ? [word.slice(0, -2)] : [];
      const said = word.endsWith('sses') ? stem(...shorter, word.slice(0, -1)) : stem(word.slice(0, -1), ...shorter);
      if (said !== null) return this.plural(said);
    }
    const ending = /(?:ed|ing)$/.exec(word)?.[0];
    if (ending !== undefined) {
      const root = word.slice(0, -ending.length);
      // "caring" is of "care" and "storing" of "store", but "singing" of "sing".
      const silent = /[aeiou][^aeiouwxy]$/.test(root);
      const doubled = /([bdfgklmnprstvz])\1$/.test(root) ? [root.slice(0, -1)] : [];
      const said = stem(...(silent ? [`${root}e`, root] : [root, `${root}e`]), ...doubled, ...(ending === 'ed' && root.endsWith('i') ? [`${root.slice(0, -1)}y`] : []));
      if (said !== null) return ending === 'ed' ? this.past(said) : this.going(said, root);
    }
    return null;
  }

  private plural(said: string): string {
    if (/[szʃʒʧʤ]$/.test(said)) return `${said}${this.accent === 'us' ? 'ᵻ' : 'ɪ'}z`;
    return `${said}${/[ptkfθ]$/.test(said) ? 's' : 'z'}`;
  }

  private past(said: string): string {
    if (/[td]$/.test(said)) return `${this.flapped(said)}${this.accent === 'us' ? 'ᵻ' : 'ɪ'}d`;
    return `${said}${/[pkfθsʃʧ]$/.test(said) ? 't' : 'd'}`;
  }

  private going(said: string, root: string): string {
    const linking = this.accent === 'gb' && /[əː]$/.test(said) && /r$/.test(root) ? 'ɹ' : '';
    return `${this.flapped(said)}${linking}ɪŋ`;
  }

  // An American t between vowels, as in "updated".
  private flapped(said: string): string {
    return this.accent === 'us' && said.endsWith('t') && VOWEL_LAST.test(said.slice(0, -1)) ? `${said.slice(0, -1)}ɾ` : said;
  }

  private contraction(ending: string, after: string): string {
    const vowel = VOWEL_LAST.test(after);
    if (ending === 'll') return vowel && !after.endsWith('ɹ') ? 'l' : 'ᵊl';
    if (ending === 'd') return vowel ? 'd' : 'əd';
    if (ending === 've') return vowel ? 'v' : 'əv';
    if (ending === 'm') return 'm';
    return this.accent === 'us' ? 'əɹ' : 'ə';
  }

  // The sounds of a compound of known words, as "worktree" is of "work" and
  // "tree": the fewest words, few of them plural before the last, as "full
  // screen" is not "fulls creen", and of those the ones whose shortest is
  // longest. Null when it is none.
  private pieces(word: string): string | null {
    if (ENDING.test(word) || BEGINNING.test(word)) return null;
    const plurals = (pieces: readonly string[]): number => pieces.slice(0, -1).filter((piece) => /[^s]s$/.test(piece)).length;
    const shortest = (pieces: readonly string[]): number => Math.min(...pieces.map((piece) => piece.length));
    const better = (one: readonly string[], other: readonly string[]): boolean => (one.length - other.length || plurals(one) - plurals(other) || shortest(other) - shortest(one)) < 0;
    const best: (string[] | null)[] = [[]];
    for (let end = 1; end <= word.length; end += 1) {
      let chosen: string[] | null = null;
      for (let start = 0; start < end; start += 1) {
        const before = best[start] ?? null;
        const piece = word.slice(start, end);
        if (before === null || before.length >= PIECES || (piece.length < PIECE && !SHORT_PIECES.has(piece)) || this.known(piece) === null) continue;
        const candidate = [...before, piece];
        if (chosen === null || better(candidate, chosen)) chosen = candidate;
      }
      best.push(chosen);
    }
    const found = best[word.length] ?? null;
    return found !== null && found.length > 1 ? compound(found.map((piece) => this.known(piece) ?? '')) : null;
  }
}
