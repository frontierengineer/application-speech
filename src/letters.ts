// How a word no lexicon has is said: as the lexicon says words spelled like
// it. Each run of letters the word shares with words it has, the longest
// first, says what those letters sound like there, and the sounds that agree
// best with one another are the word's. So it needs no rules of its own for a
// language's spelling, and says a name as the accent of its lexicon would.

// The sounds each letter makes in the lexicons, American and British: what a
// word's letters are matched to its sounds by. A letter may be silent too.
const SOUNDS: Record<string, string> = {
  a: 'æ a ə A ɑ ɑː ᵊ ɔ ɔː ɛ ɛː ɪ ɒ', b: 'b', c: 'k s ʃ ʧ', d: 'd ɾ ʤ t', e: 'ɛ ə i iː ᵻ ɪ ɜ ɜː ᵊ A j', f: 'f v', g: 'ɡ ŋ ʤ ʒ', h: 'h ʃ ʧ θ f ð', i: 'ɪ I i iː ə ʃ ɜ ɜː ᵻ ᵊ j A',
  j: 'ʤ h j ʒ', k: 'k', l: 'l ᵊ', m: 'm ᵊ', n: 'n ŋ ᵊ', o: 'ɑ ɒ ə O Q ɔ ɔː u uː Y ʌ ʊ ᵊ ɜ ɜː W w', p: 'p f', q: 'k', r: 'ɹ ə ɜː', s: 's z ʒ ʃ', t: 't ɾ ʧ ʃ θ ð ʔ',
  u: 'ʌ u uː ə W w ɜ ɜː ʊ ᵊ j ɪ', v: 'v f', w: 'w W ɔ ɔː u uː v', x: 'ks kz ɡz kʃ z', y: 'i I ɪ j ə A', z: 'z s ʒ t',
};
const SPOKEN = /[aeiouy]/;
const SILENT = 1.5;
const TWO = 3;
const UNUSUAL = 10;
const UNHEARD = Math.log(0.05);

// What a run of letters has to reach to settle a letter's sound, and how many
// of the words that share it are heard.
const LONGEST_RUN = 10;
const ENOUGH = 3;
const HEARD = 60;

const SOUND = /[ˈˌ]?[^ˈˌː]ː?/gu;
const STRESS = /[ˈˌ]/g;
const FULL = /[æaAɑɔɛɪɒiɜIOQuYʌʊW]/;
const VOWEL = /[əᵊᵻ]/;

export class Letters {
  private readonly lexicon: ReadonlyMap<string, string>;
  // Every word of the lexicon, marked off by #, which so stands for a word's
  // beginning and its end.
  private readonly words: string;
  private readonly usual = new Map<string, Set<string>>();

  constructor(lexicon: ReadonlyMap<string, string>) {
    this.lexicon = lexicon;
    this.words = `#${[...lexicon.keys()].filter((word) => /^[a-z]+$/.test(word)).join('#')}#`;
    for (const [letter, sounds] of Object.entries(SOUNDS)) this.usual.set(letter, new Set(sounds.split(' ')));
  }

  // Whether any word of the lexicon begins as text does.
  begins(text: string): boolean {
    return this.words.includes(`#${text}`);
  }

  private cost(letter: string, sounds: readonly string[]): number {
    if (sounds.length === 0) return SILENT;
    const usual = this.usual.get(letter);
    if (usual?.has(sounds.join(''))) return 0;
    const unusual = sounds.filter((sound) => !usual?.has(sound)).length;
    return unusual * UNUSUAL + (sounds.length - 1) * TWO;
  }

  // What each letter of one of the lexicon's words sounds like in it: no
  // sound, one or two. Null for a word with more sounds than that.
  private sounds(word: string): string[] | null {
    const sounds = this.lexicon.get(word)?.match(SOUND) ?? [];
    const bare = sounds.map((sound) => sound.replace(STRESS, ''));
    const width = sounds.length + 1;
    const least = new Array<number>((word.length + 1) * width).fill(Infinity);
    const taken = new Array<number>(least.length).fill(0);
    least[0] = 0;
    for (let letter = 1; letter <= word.length; letter += 1) {
      for (let end = 0; end < width; end += 1) {
        for (let count = 0; count <= Math.min(2, end); count += 1) {
          const cost = (least[(letter - 1) * width + end - count] ?? Infinity) + this.cost(word[letter - 1] ?? '', bare.slice(end - count, end));
          if (cost >= (least[letter * width + end] ?? Infinity)) continue;
          least[letter * width + end] = cost;
          taken[letter * width + end] = count;
        }
      }
    }
    if (least.at(-1) === Infinity) return null;
    const each: string[] = [];
    for (let letter = word.length, end = sounds.length; letter > 0; letter -= 1) {
      const count = taken[letter * width + end] ?? 0;
      each.unshift(sounds.slice(end - count, end).join(''));
      end -= count;
    }
    return each;
  }

  // Words of the lexicon that hold run, each with the sounds of its letters
  // and where in them run begins.
  private holding(run: string, heard: Map<string, string[] | null>, except: (word: string) => boolean): { sounds: string[]; at: number }[] {
    const found: { sounds: string[]; at: number }[] = [];
    for (let at = this.words.indexOf(run); at >= 0 && found.length < HEARD; at = this.words.indexOf(run, at + 1)) {
      const start = run.startsWith('#') ? at : this.words.lastIndexOf('#', at);
      const word = this.words.slice(start + 1, this.words.indexOf('#', start + 1));
      if (except(word)) continue;
      let sounds = heard.get(word);
      if (sounds === undefined) {
        sounds = this.sounds(word);
        heard.set(word, sounds);
      }
      if (sounds !== null) found.push({ sounds, at: at - start - 1 });
    }
    return found;
  }

  // The sounds of word, letters a to z alone, heard from the words of the
  // lexicon but those in except.
  say(word: string, except: (word: string) => boolean = () => false): string {
    const marked = `#${word}#`;
    // For each letter, how strongly the runs say that after the sound of the
    // letter before it comes this one. A run says nothing of its own first and
    // last letters, whose sounds are made by the letters beyond it.
    const follows = [...word].map(() => new Map<string, Map<string, number>>());
    const settled = [...word].map(() => 0);
    const heard = new Map<string, string[] | null>();
    for (let length = Math.min(LONGEST_RUN, marked.length); length >= 3 && settled.some((count) => count < ENOUGH); length -= 1) {
      const now = [...settled];
      for (let start = 0; start + length <= marked.length; start += 1) {
        if (!settled.slice(start, start + length - 2).some((count) => count < ENOUGH)) continue;
        const found = this.holding(marked.slice(start, start + length), heard, except);
        for (const { sounds, at } of found) {
          for (let offset = 1; offset < length - 1; offset += 1) {
            const letter = start + offset - 1;
            const after = follows[letter] as Map<string, Map<string, number>>;
            const before = sounds[at + offset - 1] ?? '';
            const sound = sounds[at + offset] ?? '';
            const context = Math.min(offset, 3) + Math.min(length - 1 - offset, 3);
            const said = after.get(before) ?? new Map<string, number>();
            said.set(sound, (said.get(sound) ?? 0) + 3 ** (length + context / 2 - 8) / Math.sqrt(found.length));
            after.set(before, said);
            if (context >= 3) now[letter] = (now[letter] ?? 0) + 1;
          }
        }
      }
      now.forEach((count, letter) => (settled[letter] = count));
    }
    // A letter in a run no word has makes its usual sound.
    follows.forEach((after, letter) => {
      if (after.size === 0) after.set('', new Map([[(SOUNDS[word[letter] ?? ''] ?? '').split(' ')[0] ?? '', 1]]));
    });
    return stressed(likeliest(follows, word));
  }
}

// The run of sounds that agree best with one another, one for each letter.
// Vowels written together are seldom all silent, but for an e alone.
function likeliest(follows: readonly Map<string, Map<string, number>>[], word: string): string[] {
  let paths = new Map<string, { before: string; silent: string; score: number; path: string[] }>([['', { before: '', silent: '', score: 0, path: [] }]]);
  for (const [letter, after] of follows.entries()) {
    const total = new Map<string, number>();
    for (const said of after.values()) for (const [sound, weight] of said) total.set(sound, (total.get(sound) ?? 0) + weight);
    const all = [...total.values()].reduce((sum, weight) => sum + weight, 0);
    const spelled = word[letter] ?? '';
    const last = !SPOKEN.test(word[letter + 1] ?? '');
    const next: typeof paths = new Map();
    for (const { before, silent, score, path } of paths.values()) {
      const said = after.get(before);
      const here = said === undefined ? 0 : [...said.values()].reduce((sum, weight) => sum + weight, 0);
      for (const [sound, weight] of total) {
        const alone = weight / all;
        const together = here > 0 ? (said?.get(sound) ?? 0) / here : alone;
        // The vowels written up to here, while none of them is heard.
        const unheard = !SPOKEN.test(spelled) ? '' : sound !== '' ? '-' : silent === '-' ? '-' : `${silent}${spelled}`;
        const mute = last && unheard !== '' && unheard !== '-' && unheard !== 'e';
        const reached = score + Math.log(0.5 * together + 0.5 * alone + 1e-6) + (mute ? UNHEARD : 0);
        const key = `${sound} ${unheard}`;
        if (reached > (next.get(key)?.score ?? -Infinity)) next.set(key, { before: sound, silent: unheard, score: reached, path: [...path, sound] });
      }
    }
    paths = next;
  }
  return [...paths.values()].reduce((best, each) => (each.score > best.score ? each : best)).path;
}

// With one main stress, on a vowel that can bear it: the first a run gave,
// else the first full vowel. A stressed schwa is said as the vowel it is the
// weak form of.
function stressed(sounds: readonly string[]): string {
  const said = sounds.join('');
  const main = said.indexOf('ˈ') >= 0 ? said.indexOf('ˈ') : said.indexOf('ˌ');
  const vowel = said.search(FULL) >= 0 ? said.search(FULL) : said.search(VOWEL);
  const at = main >= 0 ? main : vowel;
  if (at < 0) return said;
  return `${said.slice(0, at)}ˈ${said.slice(main >= 0 ? at + 1 : at).replaceAll('ˈ', 'ˌ')}`.replace(/([ˈˌ])ə(?=ɹ)/g, '$1ɜ').replace(/([ˈˌ])[əᵊ]/g, '$1ʌ').replace(/([ˈˌ])ᵻ/g, '$1ɪ');
}
