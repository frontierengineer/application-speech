// Text arrives a few words at a time, as an agent writes it, and is spoken a
// whole sentence at a time, for a sentence cut short is said as if it ended
// there. A sentence ends at a full stop, a question or an exclamation mark, or
// at the end of its line, and nowhere else.

// What a full stop follows without ending a sentence; what it may follow at
// the end of one; and what it ends only when no number comes next.
const TITLES = new Set(['mr', 'mrs', 'ms', 'dr', 'st', 'prof', 'vs', 'cf', 'e.g', 'i.e', 'approx']);
const ENDINGS = new Set(['jr', 'sr', 'inc', 'ltd']);
const NUMBERED = new Set(['no', 'nos', 'fig', 'sec', 'ch', 'p', 'pp', 'vol']);

const CLOSERS = `["'”’)\\]*_\`]*`;
const BOUNDARY = new RegExp(`[.!?…]+${CLOSERS}\\s+|\\n\\s*`, 'g');
const ENDED = new RegExp(`[.!?…]${CLOSERS}$`);
const TRAILING = new RegExp(`${CLOSERS}$`);

// Whether the sentence written so far, which a full stop or the like follows,
// goes on after it: "Dr.", an initial, "e.g.", or the number of an item in a
// list. after is what comes next: empty when that has yet to come, so "etc."
// may go on, and null when nothing is coming.
function goesOn(written: string, after: string | null): boolean {
  const bare = written.trimEnd().replace(TRAILING, '');
  if (/(?:\.\.|…)$/.test(bare)) return after !== null && /^(?:$|[a-z])/.test(after);
  if (!bare.endsWith('.')) return false;
  const word = /([^\s("'“‘*_]+)\.$/.exec(bare)?.[1]?.toLowerCase() ?? '';
  if (TITLES.has(word) || /^[a-z]$/.test(word) || /^[\s*_#>"'(-]*\d{1,3}\.$/.test(bare)) return true;
  if (after === null) return false;
  if (NUMBERED.has(word)) return /^(?:$|\d)/.test(after);
  if (word === 'etc') return !/^[A-Z]/.test(after);
  return ENDINGS.has(word) || /^(?:[a-z]\.)+[a-z]$/.test(word);
}

// The whole sentences at the start of text, and what is left, whose end has
// not come.
export function sentencesOf(text: string): { sentences: string[]; rest: string } {
  const sentences: string[] = [];
  let start = 0;
  for (const match of text.matchAll(BOUNDARY)) {
    const end = match.index + match[0].length;
    if (!match[0].includes('\n') && goesOn(text.slice(start, end), text.slice(end))) continue;
    const sentence = text.slice(start, end).trim();
    if (sentence !== '') sentences.push(sentence);
    start = end;
  }
  return { sentences, rest: text.slice(start) };
}

// Whether text ends a sentence as it stands, with nothing more coming.
export const ended = (text: string): boolean => ENDED.test(text.trimEnd()) && !goesOn(text, null);

// sounds in as few parts as have no more than most, cut between words, each
// about as long as the others so that none is a scrap.
export function parted(sounds: string, most: number): string[] {
  const parts: string[] = [];
  let rest = sounds;
  while (rest.length > most) {
    const even = Math.ceil(rest.length / Math.ceil(rest.length / most));
    const space = rest.lastIndexOf(' ', even);
    const cut = space > 0 ? space : even;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return [...parts, rest].filter((part) => part !== '');
}
