/** The weight of each term. The squares of all weights add up to 1. */
export type TermVector = ReadonlyMap<string, number>;

/**
 * From this value on, two documents are about the same subject. On samples, documents of different
 * subjects had at most 0.07 in common.
 */
export const relatedFrom = 0.1;
/** All pairs of these are compared. The others join the group that suits them best. */
const mostToCompare = 1500;
const documentsAtOnce = 50;

/** Gives terms more weight that a document uses often and that few documents use. */
export function weigh(
  terms: Iterable<{ term: string; count: number }>,
  documentsWith: (term: string) => number,
  documentCount: number,
): TermVector {
  const weights = new Map<string, number>();
  for (const { term, count } of terms) {
    const rarity = 1 + Math.log((documentCount + 1) / (documentsWith(term) + 1));
    weights.set(term, (1 + Math.log(count)) * rarity);
  }
  return normalise(weights);
}

function normalise(weights: Map<string, number>): TermVector {
  const length = Math.hypot(...weights.values()) || 1;
  return new Map([...weights].map(([term, weight]) => [term, weight / length]));
}

/** From 0 for nothing in common to 1 for the same use of words. */
export function similarityOf(first: TermVector, second: TermVector): number {
  const [small, large] = first.size < second.size ? [first, second] : [second, first];
  let sum = 0;
  for (const [term, weight] of small) sum += weight * (large.get(term) ?? 0);
  return sum;
}

/** The terms that contribute most to the similarity of two documents. */
export function commonTerms(first: TermVector, second: TermVector, most: number): string[] {
  const common = [...first]
    .map(([term, weight]) => ({ term, score: weight * (second.get(term) ?? 0) }))
    .filter(({ score }) => score > 0);
  return chooseTerms(common, most);
}

/** From this part of the score of a word on, a phrase that contains it says more. */
const phraseShare = 0.4;

/** Takes the best terms. A phrase replaces its words: "wind turbine" says "wind" and "turbine". */
function chooseTerms(terms: { term: string; score: number }[], most: number): string[] {
  const order = terms.toSorted((a, b) => b.score - a.score || (a.term < b.term ? -1 : 1));
  const phrases = order.filter(({ term }) => term.includes(' '));
  const chosen: string[] = [];
  for (const { term, score } of order) {
    if (chosen.length === most) break;
    const phrase = phrases.find(
      (other) => other.score >= score * phraseShare && other.term.split(' ').includes(term),
    );
    const best = phrase?.term ?? term;
    const known = chosen.flatMap((other) => other.split(' '));
    if (!known.includes(term) && !best.split(' ').some((word) => known.includes(word))) {
      chosen.push(best);
    }
  }
  return chosen;
}

/** The terms that most documents of a group share, best first. */
export function describeGroup(vectors: TermVector[], most: number): string[] {
  const totals = new Map<string, { weight: number; documents: number }>();
  for (const vector of vectors) {
    for (const [term, weight] of vector) {
      const total = totals.get(term) ?? { weight: 0, documents: 0 };
      totals.set(term, { weight: total.weight + weight, documents: total.documents + 1 });
    }
  }
  const terms = [...totals]
    .filter(([, { documents }]) => documents > 1 || vectors.length === 1)
    .map(([term, { weight, documents }]) => ({ term, score: weight * documents }));
  return chooseTerms(terms, most);
}

const pause = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Puts documents about the same subject into groups, by joining the two most similar groups until
 * no two of them are similar enough. Returns the positions of the documents, largest group first.
 */
export async function groupBySubject(vectors: TermVector[]): Promise<number[][]> {
  const step = Math.max(1, vectors.length / mostToCompare);
  const compared = Array.from({ length: Math.min(vectors.length, mostToCompare) }, (_, index) =>
    Math.floor(index * step),
  );
  const groups = await joinSimilar(compared.map((index) => vectors[index] ?? new Map()));
  const result = groups.map((group) => group.map((index) => compared[index] ?? 0));

  if (compared.length < vectors.length) {
    const centres = result.map((group) => centreOf(group.map((index) => vectors[index])));
    const known = new Set(compared);
    for (const [index, vector] of vectors.entries()) {
      if (known.has(index)) continue;
      const scores = centres.map((centre) => similarityOf(vector, centre));
      const best = Math.max(...scores);
      if (best >= relatedFrom) result[scores.indexOf(best)]?.push(index);
      else result.push([index]);
      if (index % documentsAtOnce === 0) await pause();
    }
  }
  return result
    .map((group) => group.sort((a, b) => a - b))
    .sort((a, b) => b.length - a.length || (a[0] ?? 0) - (b[0] ?? 0));
}

function centreOf(vectors: (TermVector | undefined)[]): TermVector {
  const sum = new Map<string, number>();
  for (const vector of vectors) {
    for (const [term, weight] of vector ?? []) sum.set(term, (sum.get(term) ?? 0) + weight);
  }
  return normalise(sum);
}

/** Average linkage with chains of nearest neighbours, which needs one table of similarities. */
async function joinSimilar(vectors: TermVector[]): Promise<number[][]> {
  const count = vectors.length;
  const table = new Float32Array(count * count);
  const users = new Map<string, { index: number; weight: number }[]>();
  for (const [index, vector] of vectors.entries()) {
    for (const [term, weight] of vector) {
      const others = users.get(term) ?? [];
      for (const other of others) {
        const cell = index * count + other.index;
        table[cell] = (table[cell] ?? 0) + weight * other.weight;
      }
      others.push({ index, weight });
      users.set(term, others);
    }
    for (let other = 0; other < index; other += 1) {
      table[other * count + index] = table[index * count + other] ?? 0;
    }
    if (index % documentsAtOnce === 0) await pause();
  }

  const groups = new Map(vectors.map((_, index) => [index, [index]]));
  const finished: number[][] = [];
  let chain: number[] = [];
  let steps = 0;
  while (groups.size > 0) {
    const [start = 0] = groups.keys();
    if (chain.length === 0) chain = [start];
    const current = chain.at(-1) ?? 0;
    const previous = chain.at(-2);
    let nearest = -1;
    let similarity = relatedFrom;
    for (const other of groups.keys()) {
      const value = table[current * count + other] ?? 0;
      if (other === current || value < similarity) continue;
      if (value > similarity || nearest === -1 || other === previous) {
        nearest = other;
        similarity = value;
      }
    }
    if (nearest === -1) {
      // Joining others can only make them less similar to this group, so it is complete.
      finished.push(groups.get(current) ?? []);
      groups.delete(current);
      chain.pop();
    } else if (nearest === previous) {
      const [a, b] = [groups.get(current) ?? [], groups.get(nearest) ?? []];
      for (const other of groups.keys()) {
        const joined =
          ((table[current * count + other] ?? 0) * a.length +
            (table[nearest * count + other] ?? 0) * b.length) /
          (a.length + b.length);
        table[nearest * count + other] = joined;
        table[other * count + nearest] = joined;
      }
      groups.set(nearest, [...b, ...a]);
      groups.delete(current);
      chain = chain.slice(0, -2);
    } else {
      chain.push(nearest);
    }
    steps += 1;
    if (steps % documentsAtOnce === 0) await pause();
  }
  return finished;
}
