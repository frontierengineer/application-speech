// Text as an agent writes it, turned into words and the marks between them,
// for src/pronounce.ts to say: numbers into words, as a year, an amount of
// money, a percentage, a time, a length or size, an ordinal or a version;
// abbreviations into what they are short for; a link into "a link"; the dot
// within a file's name into "dot"; and Markdown and symbols away.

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

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// A unit written after a number, and what it is short for, said of one and of
// more.
const UNITS: Record<string, readonly [string, string]> = {
  ms: ['millisecond', 'milliseconds'], s: ['second', 'seconds'], sec: ['second', 'seconds'], min: ['minute', 'minutes'], h: ['hour', 'hours'], hr: ['hour', 'hours'], hrs: ['hour', 'hours'],
  KB: ['kilobyte', 'kilobytes'], kB: ['kilobyte', 'kilobytes'], MB: ['megabyte', 'megabytes'], GB: ['gigabyte', 'gigabytes'], TB: ['terabyte', 'terabytes'], KiB: ['kibibyte', 'kibibytes'], MiB: ['mebibyte', 'mebibytes'], GiB: ['gibibyte', 'gibibytes'],
  Hz: ['hertz', 'hertz'], kHz: ['kilohertz', 'kilohertz'], MHz: ['megahertz', 'megahertz'], GHz: ['gigahertz', 'gigahertz'], dB: ['decibel', 'decibels'],
  px: ['pixel', 'pixels'], mm: ['millimeter', 'millimeters'], cm: ['centimeter', 'centimeters'], km: ['kilometer', 'kilometers'], kg: ['kilogram', 'kilograms'],
};
const UNIT = /(\d) ?([A-Za-z]{1,3})(?![A-Za-z0-9'])/g;
// What an s after is a decade's, as in "the 1990s", not seconds.
const DECADE = /(?:\d{4}|(?:\b(?:the|early|late|mid)[ -]|')\d0)$/i;

function unit(match: string, digit: string, name: string, at: number, text: string): string {
  const names = Object.hasOwn(UNITS, name) ? UNITS[name] : undefined;
  const before = text.slice(0, at + 1);
  if (names === undefined || (name === 's' && DECADE.test(before)) || /[A-Za-z]\d+$/.test(before)) return match;
  return `${digit} ${/(?:^|[^\d.,])1$/.test(before) ? names[0] : names[1]}`;
}

const THOUSANDS: Record<string, string> = { k: 'thousand', K: 'thousand', M: 'million', B: 'billion', T: 'trillion' };

// Abbreviations, and what each is said as. The dot of one that ends a
// sentence stays.
const SHORT_FOR: readonly (readonly [RegExp, string])[] = [
  [/\be\.g\.?(?=[\s,])/gi, 'for example'], [/\bi\.e\.?(?=[\s,])/gi, 'that is'], [/\betc\.(?=\s*[a-z,;:)])/g, 'etc'], [/\b(vs|Mr|Mrs|Dr|Prof)\.(?=\s)/gi, '$1'], [/\bapprox\.(?=\s)/gi, 'approximately'],
  [/\bNo\.(?=\s?\d)/g, 'number'], [/\bfig\.(?=\s?\d)/gi, 'figure'], [/\bSt\.(?=\s[A-Z])/g, 'Saint'], [/\bMs\.(?=\s)/g, 'Miz'], [/\bJr\b/g, 'junior'], [/\bSr\b/g, 'senior'],
  [/\bk8s\b/gi, 'kubernetes'], [/\b([CF])#/g, '$1 sharp'], [/(\d) ?([ap])\.m\.(?=\s[a-z0-9])/g, '$1 $2m'],
];

// A commit's hash, letters and digits alike, of which this many are said.
const HASH = /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,64}\b/g;
const HASH_SAID = 7;

const NUMBER = /(\$)?(\d[\d,]*\d|\d)((?:\.\d+)*)(%|st|nd|rd|th|s)?(?![A-Za-z0-9])/g;
const SYMBOLS: Record<string, string> = { '&': 'and', '+': 'plus', '=': 'equals', '@': 'at' };

export function speakable(text: string): string {
  const plain = text
    .normalize('NFD').replace(/\p{Mn}/gu, '')
    .replace(/(?:https?:\/\/|www\.)[^\s<>"]*[^\s<>".,!?;:)\]]/g, 'a link')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\.{2,}/g, '…');
  return SHORT_FOR.reduce((all, [short, long]) => all.replace(short, long), plain)
    // "U.S." is "US", and is spelled as that is.
    .replace(/\b(?:[A-Z]\.){2,}/g, (initials, at: number, all: string) => `${initials.replaceAll('.', '')}${all.slice(at + initials.length).trim() === '' ? '.' : ''}`)
    .replace(HASH, (hash) => ` ${[...hash.slice(0, HASH_SAID).toUpperCase()].join(' ')} `)
    .replace(/\b(\d{4})-(\d{2})-(\d{2})(?:T(?=\d{2}:)|\b)/g, (match, whole: string, month: string, day: string) => (MONTHS[Number(month) - 1] === undefined ? match : `${MONTHS[Number(month) - 1]} ${ordinal(Number(day))}, ${whole} `))
    .replace(/(\d) ?([ap])(?:m|\.m)\b/gi, (_, digit: string, half: string) => `${digit} ${half.toUpperCase()} M`)
    .replace(/(^|[^\d:])(\d{1,2}):(\d{2})(?![\d:])/g, (_, before: string, hour: string, minute: string) => `${before}${clock(Number(hour), Number(minute))}`)
    .replace(/°\s*C\b/g, ' degrees Celsius').replace(/°\s*F\b/g, ' degrees Fahrenheit').replace(/°/g, ' degrees')
    .replace(/\$(\d[\d,]*(?:\.\d+)?) ?(?:([kKMBT])|(thousand|million|billion|trillion))\b/g, (_, amount: string, letter: string | undefined, scale: string | undefined) => `${amount} ${scale ?? THOUSANDS[letter ?? ''] ?? ''} dollars`)
    .replace(/(^|[^A-Za-z\d.])(\d[\d,]*(?:\.\d+)?)([kKMBT])\b/g, (match, before: string, amount: string, letter: string) => (/^[48]$/.test(amount) && letter === 'K' ? match : `${before}${amount} ${THOUSANDS[letter] ?? ''}`))
    .replace(UNIT, unit)
    .replace(/\b(?:version )?v(\d)/gi, 'version $1')
    .replace(/(\d)(?!(?:st|nd|rd|th|s)\b)(?=[A-Za-z])/g, '$1 ')
    .replace(/\(\)/g, '')
    .replace(/([a-z])\.(?=[A-Z][a-z])/g, '$1. ')
    .replace(/(^|[\s("'`/])\.(?=[A-Za-z])/g, '$1dot ').replace(/([A-Za-z0-9])\.(?=[A-Za-z])/g, '$1 dot ')
    .replace(/\s*(?:[-=]>|→)\s*/g, ' to ')
    .replace(/(\d)\s*[-–]\s*(?=\d)/g, '$1 to ')
    .replace(/(^|[\s(])[-−](?=\d)/g, '$1minus ')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\s+[-–]+\s+|\s*(?:—|–|(?<=\S)--(?=\S))\s*/g, ' — ')
    .replace(NUMBER, (_, currency: string | undefined, whole: string, fractions: string, suffix: string | undefined) => ` ${numberWords(currency ?? '', whole, fractions, suffix ?? '')} `)
    .replace(/[&+=@]/g, (symbol) => ` ${SYMBOLS[symbol] ?? ''} `)
    .replace(/[^A-Za-z\s.,!?;:'"()…—]/g, ' ').replace(/\s+([.,!?;:…])/g, '$1').replace(/\s+/g, ' ').trim();
}
