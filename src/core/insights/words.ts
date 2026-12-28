import {
  ces,
  dan,
  deu,
  eng,
  fin,
  fra,
  hun,
  ita,
  nld,
  nob,
  pol,
  por,
  ron,
  rus,
  spa,
  swe,
  tur,
} from 'stopword';

/** Words that are in documents of every subject. */
const generalWords =
  'its our ours your yours their theirs his her hers him them they we us you she who whom whose ' +
  'which what when where why how if then than because while until again once same own few more ' +
  'most other others some only very just both during through before into onto out over been being ' +
  'were was does did doing done having there here these those along among around ' +
  'shall may must should would could might each every per upon such any will can cannot following ' +
  'above below within without between under please also etc page pages table figure section chapter ' +
  'number date name yes no new one two three four five six seven eight nine ten first second third ' +
  'january february march april june july august september october november december ' +
  'monday tuesday wednesday thursday friday saturday sunday day days week weeks month months year ' +
  'years januar februar märz mai juni juli oktober dezember seite seiten tabelle abschnitt soll ' +
  'sollte muss müssen darf dürfen kann können jahr jahre monat monate tag tage woche wochen';

const ignored = new Set([
  ...[ces, dan, deu, eng, fin, fra, hun, ita, nld, nob, pol, por, ron, rus, spa, swe, tur].flat(),
  ...generalWords.split(' '),
]);

const wide = String.raw`[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]`;
/**
 * Chinese and Japanese have no spaces, so every character counts as a word. A number with
 * separators, such as 1,150 or 12.03.2025, is one word. Otherwise, 1,150 and 1,200 would have the 1
 * in common.
 */
const anyWord = new RegExp(
  String.raw`${wide}|\p{N}+(?:[.,:/'’-]\p{N}+)+|(?:(?!${wide})[\p{L}\p{M}\p{N}])+`,
  'gu',
);

/** A number that stands for a word. Different words almost never have the same one. */
function hashOf(word: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < word.length; index += 1) {
    hash = Math.imul(hash ^ word.charCodeAt(index), 0x01000193);
  }
  return hash >>> 0;
}

/** The words of a text in their order, each with its place. */
export interface WordList {
  hashes: number[];
  /** The number of the text that holds each word, and its position there. */
  texts: number[];
  starts: number[];
  ends: number[];
}

/** Reads words without a difference between upper and lower case. Punctuation does not count. */
export function readWords(texts: string[], most = Infinity): WordList {
  const words: WordList = { hashes: [], texts: [], starts: [], ends: [] };
  for (const [index, text] of texts.entries()) {
    for (const match of text.matchAll(anyWord)) {
      if (words.hashes.length >= most) return words;
      words.hashes.push(hashOf(match[0].toLowerCase()));
      words.texts.push(index);
      words.starts.push(match.index);
      words.ends.push(match.index + match[0].length);
    }
  }
  return words;
}

export interface Term {
  /** The same for singular and plural, and for upper and lower case. */
  key: string;
  /** How the documents write it most often. */
  label: string;
  count: number;
}

const keyOf = (word: string) => {
  if (word.length < 5) return word;
  return /(?:[xz]|ch|sh)es$/.test(word) ? word.slice(0, -2) : word.replace(/(?<=[^s])s$/, '');
};

/** Counts the words and pairs of words that say what a text is about, most frequent first. */
export function findTerms(texts: Iterable<string>, most: number): Term[] {
  const found = new Map<string, { count: number; labels: Map<string, number> }>();
  const add = (key: string, label: string) => {
    const entry = found.get(key) ?? { count: 0, labels: new Map<string, number>() };
    entry.count += 1;
    entry.labels.set(label, (entry.labels.get(label) ?? 0) + 1);
    found.set(key, entry);
  };
  for (const text of texts) {
    let previous: { key: string; label: string; end: number } | undefined;
    for (const match of text.matchAll(
      /\p{Script=Han}{2}|\p{L}[\p{L}\p{M}]*(?:[-’'][\p{L}\p{M}]+)*/gu,
    )) {
      const [label] = match;
      const word = label.toLowerCase();
      const isWide = /\p{Script=Han}/u.test(word);
      if ((!isWide && word.length < 3) || ignored.has(word)) {
        previous = undefined;
        continue;
      }
      const key = keyOf(word);
      add(key, label);
      const end = match.index + label.length;
      if (previous && !isWide && text.slice(previous.end, match.index) === ' ') {
        add(`${previous.key} ${key}`, `${previous.label} ${label}`);
      }
      previous = { key, label, end };
    }
  }
  return [...found]
    .map(([key, { count, labels }]) => {
      const [label = key] = [...labels].sort((a, b) => b[1] - a[1])[0] ?? [];
      return { key, label, count };
    })
    .sort(
      (a, b) =>
        b.count - a.count ||
        Number(a.key.includes(' ')) - Number(b.key.includes(' ')) ||
        (a.key < b.key ? -1 : 1),
    )
    .slice(0, most);
}
