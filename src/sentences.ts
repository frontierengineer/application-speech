// Splits text as it streams in into what can be spoken now: each whole
// sentence, and what is left to wait for more. A sentence ends at a full
// stop, question or exclamation mark followed by a space, or at a line
// break, but not after a title or an initial. Text that runs on past
// LONGEST characters is cut at its last comma, colon, semicolon or space, so
// a long sentence starts speaking before it ends.
const ABBREVIATIONS = new Set(['mr', 'mrs', 'ms', 'dr', 'st', 'vs', 'etc', 'jr', 'sr', 'prof', 'inc', 'ltd', 'no', 'fig', 'approx', 'e.g', 'i.e', 'cf']);
const LONGEST = 300;
const BOUNDARY = /([.!?…]+)(["'”’)\]]*)(\s+)|\n+/g;

const continues = (before: string): boolean => {
  const word = /(\S+)\.$/.exec(before)?.[1]?.toLowerCase() ?? '';
  return ABBREVIATIONS.has(word) || /^[a-z]$/.test(word) || /^([a-z]\.)+[a-z]$/.test(word);
};

export function sentencesOf(text: string): { sentences: string[]; rest: string } {
  const sentences: string[] = [];
  let start = 0;
  for (const match of text.matchAll(BOUNDARY)) {
    const end = match.index + match[0].length;
    if (match[1] !== undefined && match[1] === '.' && continues(text.slice(start, match.index + 1))) continue;
    const sentence = text.slice(start, end).trim();
    if (sentence !== '') sentences.push(sentence);
    start = end;
  }
  let rest = text.slice(start);
  while (rest.length > LONGEST) {
    const window = rest.slice(0, LONGEST);
    const cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(': '));
    const at = cut > 0 ? cut + 1 : window.lastIndexOf(' ') > 0 ? window.lastIndexOf(' ') : LONGEST;
    const piece = rest.slice(0, at).trim();
    if (piece !== '') sentences.push(piece);
    rest = rest.slice(at).replace(/^\s+/, '');
  }
  return { sentences, rest };
}
