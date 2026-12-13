// Kokoro, as sherpa-onnx runs it, speaks only the words in its lexicon and
// skips the rest without a sound: every number, and every name or word it
// does not know. This turns text into words it knows before it is spoken:
// numbers into words, as a year, an amount of money, a percentage, an
// ordinal or a version; a word it does not know into known words it is made
// of, as "Frontierengineer" is "frontier engineer", else spelled out letter
// by letter, as an acronym is; and a link into "a link".

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = ['', 'thousand', 'million', 'billion', 'trillion'];
const ORDINALS: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
const LONGEST_NUMBER = 15;

const underHundred = (n: number): string[] => (n < 20 ? [ONES[n] ?? ''] : n % 10 === 0 ? [TENS[Math.floor(n / 10)] ?? ''] : [TENS[Math.floor(n / 10)] ?? '', ONES[n % 10] ?? '']);

const underThousand = (n: number): string[] => {
  const words: string[] = [];
  if (n >= 100) words.push(ONES[Math.floor(n / 100)] ?? '', 'hundred');
  if (n % 100 > 0) words.push(...underHundred(n % 100));
  return words;
};

export function cardinal(n: number): string {
  if (n === 0) return 'zero';
  const groups: number[] = [];
  for (let rest = n; rest > 0; rest = Math.floor(rest / 1000)) groups.push(rest % 1000);
  const words: string[] = [];
  for (let index = groups.length - 1; index >= 0; index -= 1) {
    const group = groups[index] ?? 0;
    if (group === 0) continue;
    words.push(...underThousand(group));
    if (SCALES[index]) words.push(SCALES[index] ?? '');
  }
  return words.join(' ');
}

export const digits = (text: string): string => [...text].map((digit) => ONES[Number(digit)] ?? '').join(' ');

// As a year is said: nineteen eighty-four, nineteen oh five, two thousand
// and six, twenty twenty-six.
export function year(n: number): string {
  if (n >= 2000 && n < 2010) return n === 2000 ? 'two thousand' : `two thousand ${ONES[n - 2000]}`;
  const century = underHundred(Math.floor(n / 100)).join(' ');
  const rest = n % 100;
  if (rest === 0) return `${century} hundred`;
  return rest < 10 ? `${century} oh ${ONES[rest]}` : `${century} ${underHundred(rest).join(' ')}`;
}

const lastWord = (words: string, change: (word: string) => string): string => {
  const at = words.lastIndexOf(' ');
  return `${words.slice(0, at + 1)}${change(words.slice(at + 1))}`;
};

export const ordinal = (n: number): string => lastWord(cardinal(n), (word) => ORDINALS[word] ?? (word.endsWith('y') ? `${word.slice(0, -1)}ieth` : `${word}th`));

const plural = (words: string): string => lastWord(words, (word) => (word.endsWith('y') ? `${word.slice(0, -1)}ies` : word.endsWith('x') ? `${word}es` : `${word}s`));

const yearLike = (whole: string): boolean => /^\d{4}$/.test(whole) && Number(whole) >= 1100 && Number(whole) < 2100;

function numberWords(currency: string, whole: string, fractions: string, suffix: string): string {
  const parts = fractions === '' ? [] : fractions.slice(1).split('.');
  if (/,/.test(whole) && !/^\d{1,3}(,\d{3})+$/.test(whole)) {
    return whole.split(',').filter(Boolean).map((piece) => numberWords('', piece, '', '')).join(', ');
  }
  const plain = whole.replace(/,/g, '');
  if (plain.length > LONGEST_NUMBER || (plain.length > 1 && plain.startsWith('0') && currency === '' && parts.length === 0)) return `${digits(plain)}${suffix === '%' ? ' percent' : ''}`;
  const n = Number(plain);
  if (currency !== '') {
    const dollars = `${cardinal(n)} ${n === 1 ? 'dollar' : 'dollars'}`;
    const cents = parts.length === 1 && parts[0]?.length === 2 ? Number(parts[0]) : 0;
    if (parts.length === 0 || (parts.length === 1 && cents === 0 && parts[0]?.length === 2)) return dollars;
    if (cents > 0) return `${dollars} and ${cardinal(cents)} ${cents === 1 ? 'cent' : 'cents'}`;
    return `${cardinal(n)} point ${parts.map(digits).join(' point ')} dollars`;
  }
  if (parts.length > 0) return `${cardinal(n)} point ${parts.map(digits).join(' point ')}${suffix === '%' ? ' percent' : ''}`;
  if (suffix === '%') return `${cardinal(n)} percent`;
  if (suffix === 'st' || suffix === 'nd' || suffix === 'rd' || suffix === 'th') return ordinal(n);
  const spoken = yearLike(plain) && plain === whole ? year(n) : cardinal(n);
  return suffix === 's' ? plural(spoken) : spoken;
}

// As a time on a clock is said: nine thirty, nine oh five, nine o'clock.
const clock = (hour: number, minute: number): string => {
  if (hour > 23 || minute > 59) return `${cardinal(hour)} ${cardinal(minute)}`;
  if (minute === 0) return `${cardinal(hour)} o'clock`;
  return minute < 10 ? `${cardinal(hour)} oh ${ONES[minute]}` : `${cardinal(hour)} ${underHundred(minute).join(' ')}`;
};

const spell = (word: string): string => [...word.toLowerCase().replace(/[^a-z]/g, '')].join(' ');

// The fewest known words, of at least two letters each and no more than
// three, that word is made of, preferring long ones; null when there are none.
function segmented(word: string, known: (word: string) => boolean): string[] | null {
  const best: (string[] | null)[] = [[]];
  for (let end = 1; end <= word.length; end += 1) {
    let chosen: string[] | null = null;
    for (let start = Math.max(0, end - 24); start <= end - 2; start += 1) {
      const before = best[start];
      const piece = word.slice(start, end);
      if (before === null || before === undefined || before.length >= 3 || !known(piece)) continue;
      const candidate = [...before, piece];
      if (chosen === null || candidate.length < chosen.length || (candidate.length === chosen.length && Math.max(...candidate.map((p) => p.length)) > Math.max(...chosen.map((p) => p.length)))) chosen = candidate;
    }
    best.push(chosen);
  }
  const found = best[word.length] ?? null;
  return found !== null && found.length > 1 ? found : null;
}

function wordOf(word: string, known: (word: string) => boolean): string {
  const lower = word.toLowerCase();
  if (known(lower)) return word;
  const bare = lower.replace(/^'+|'+$/g, '');
  if (bare !== lower && known(bare)) return bare;
  // A possessive the lexicon lacks, as it lacks "Baker's", is skipped whole,
  // so it is said as the plural, which sounds the same, else without its 's.
  const owner = bare.endsWith("'s") ? bare.slice(0, -2) : '';
  if (owner !== '' && known(`${owner}s`)) return `${owner}s`;
  if (owner !== '' && known(owner)) return owner;
  const parts = word.replace(/'/g, '').split(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/);
  if (parts.length > 1) return parts.map((part) => wordOf(part, known)).join(' ');
  if (/^[A-Z]{2,6}s?$/.test(word.replace(/'/g, ''))) return spell(word.replace(/s$/, ''));
  // A plural the lexicon lacks, as it lacks "degrees", is said as its
  // singular, rather than spelled.
  const singular = /^[a-z]{3,}s$/.test(bare) ? [bare.slice(0, -1), bare.replace(/es$/, ''), bare.replace(/ies$/, 'y')].find((stem) => stem !== bare && known(stem)) : undefined;
  if (singular !== undefined) return singular;
  const pieces = segmented(bare.replace(/'/g, ''), known);
  return pieces !== null ? pieces.join(' ') : spell(bare);
}

const TOKEN = /(https?:\/\/[^\s<>"]+|www\.[^\s<>"]+)|(\$)?(\d[\d,]*\d|\d)((?:\.\d+)*)(%|st|nd|rd|th|s)?(?![A-Za-z0-9])|([A-Za-z][A-Za-z']*)|([&+=@])/g;
const SYMBOLS: Record<string, string> = { '&': 'and', '+': 'plus', '=': 'equals', '@': 'at' };

export function speakable(text: string, known: (word: string) => boolean): string {
  const normal = text
    .normalize('NFD').replace(/\p{Mn}/gu, '')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, ' - ')
    .replace(/(^|[^\d:])(\d{1,2}):(\d{2})(?![\d:])/g, (_, before: string, hour: string, minute: string) => `${before}${clock(Number(hour), Number(minute))}`)
    .replace(/°\s*C\b/g, ' degrees Celsius').replace(/°\s*F\b/g, ' degrees Fahrenheit').replace(/°/g, ' degrees')
    .replace(/\bv(\d)/gi, 'version $1')
    .replace(/([A-Za-z])-(\d)/g, '$1 $2')
    .replace(/(\d)\s*-\s*(\d)/g, '$1 to $2')
    .replace(/(^|[\s(])[-−](\d)/g, '$1minus $2')
    .replace(/([A-Za-z])-(?=[A-Za-z])/g, '$1 ')
    .replace(/[*_#~|<>[\]{}\\^`]/g, ' ');
  const spoken = normal.replace(TOKEN, (match, link: string | undefined, currency: string | undefined, whole: string | undefined, fractions: string | undefined, suffix: string | undefined, word: string | undefined, symbol: string | undefined) => {
    if (link !== undefined) return 'a link';
    if (whole !== undefined) return ` ${numberWords(currency ?? '', whole, fractions ?? '', suffix ?? '')} `;
    if (word !== undefined) return wordOf(word, known);
    if (symbol !== undefined) return ` ${SYMBOLS[symbol] ?? ''} `;
    return match;
  });
  return spoken.replace(/[^A-Za-z0-9\s.,!?;:'"()-]/g, ' ').replace(/\s+([.,!?;:])/g, '$1').replace(/\s+/g, ' ').trim();
}
