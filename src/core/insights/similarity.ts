import type { WordList } from './words';

/** Words of the phrases that are compared. */
const phraseLength = 5;
/** Neighbouring phrases of which one represents all. */
const windowLength = 8;
/** Shorter passages are in many documents by accident, such as "in accordance with the". */
export const shortestPassage = phraseLength + windowLength - 1;
/** Places of the same phrase that are tried, so that repetitive texts do not take long. */
const placesToTry = 16;

function phrasesOf({ hashes }: WordList): number[] {
  const phrases: number[] = [];
  for (let start = 0; start + phraseLength <= hashes.length; start += 1) {
    let phrase = 17;
    for (let offset = 0; offset < phraseLength; offset += 1) {
      phrase = Math.imul(phrase ^ (hashes[start + offset] ?? 0), 0x01000193);
      phrase ^= phrase >>> 15;
    }
    phrases.push(phrase >>> 0);
  }
  return phrases;
}

/**
 * Chooses phrases that represent a text ("winnowing"): the one with the smallest number of each
 * window. Two texts with a passage of `shortestPassage` words in common always share a phrase.
 */
export function fingerprintOf(words: WordList): Set<number> {
  const phrases = phrasesOf(words);
  const chosen = new Set<number>();
  const last = Math.max(0, phrases.length - windowLength);
  for (let start = 0; start <= last && phrases.length > 0; start += 1) {
    let smallest = Infinity;
    const end = Math.min(phrases.length, start + windowLength);
    for (let index = start; index < end; index += 1) {
      smallest = Math.min(smallest, phrases[index] ?? Infinity);
    }
    chosen.add(smallest);
  }
  return chosen;
}

/** A passage that is in both texts, by the positions of its first word. */
export interface CommonPassage {
  first: number;
  second: number;
  length: number;
}

/** Finds the passages of the first text that are also in the second one, in the order of the first. */
export function findCommonPassages(first: WordList, second: WordList): CommonPassage[] {
  const places = new Map<number, number[]>();
  for (const [place, phrase] of phrasesOf(second).entries()) {
    const known = places.get(phrase);
    if (!known) places.set(phrase, [place]);
    else if (known.length < placesToTry) known.push(place);
  }
  const lengthAt = (a: number, b: number) => {
    let length = 0;
    while (
      a + length < first.hashes.length &&
      b + length < second.hashes.length &&
      first.hashes[a + length] === second.hashes[b + length]
    ) {
      length += 1;
    }
    return length;
  };

  const found: CommonPassage[] = [];
  const phrases = phrasesOf(first);
  let position = 0;
  while (position < phrases.length) {
    let best: CommonPassage | undefined;
    for (const place of places.get(phrases[position] ?? -1) ?? []) {
      const length = lengthAt(position, place);
      if (length > (best?.length ?? shortestPassage - 1)) {
        best = { first: position, second: place, length };
      }
    }
    if (best) found.push(best);
    position += best?.length ?? 1;
  }
  return found;
}

export interface Overlap {
  /** Words of the first text that are also in the second one. */
  words: number;
  /** Parts of each text that are in the other one, from 0 to 1. */
  firstShare: number;
  secondShare: number;
}

export function measureOverlap(first: WordList, second: WordList): Overlap {
  const total = (passages: CommonPassage[]) =>
    passages.reduce((sum, { length }) => sum + length, 0);
  const words = total(findCommonPassages(first, second));
  // Each direction counts for itself, because one text can repeat what the other says once.
  const back = words === 0 ? 0 : total(findCommonPassages(second, first));
  return {
    words,
    firstShare: words / Math.max(1, first.hashes.length),
    secondShare: back / Math.max(1, second.hashes.length),
  };
}
