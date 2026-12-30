import type { SearchResult } from '../../shared/domain/search';

/** A passage that the model may use. The model only knows its tag, so it cannot invent a source. */
export interface Evidence extends SearchResult {
  tag: number;
}

export interface Candidate {
  result: SearchResult;
  tokens: number;
}

interface Limits {
  /** Tokens of all passages together. */
  budget: number;
  /** Ranks that a document loses for each chosen passage. */
  penalty: number;
  /** The largest number of passages. */
  most: number;
}

/**
 * Chooses passages until the budget is used. The candidates are sorted, best first. A document loses
 * rank with each passage that was chosen from it, so that a long one cannot displace all others.
 */
export function chooseEvidence(
  candidates: Candidate[],
  { budget, penalty, most }: Limits,
): SearchResult[] {
  const remaining = candidates.map((candidate, rank) => ({ ...candidate, rank }));
  const chosenFrom = new Map<number, number>();
  const chosen: SearchResult[] = [];
  let left = budget;
  while (remaining.length > 0 && chosen.length < most) {
    const position = ({ rank, result }: (typeof remaining)[number]) =>
      rank + penalty * (chosenFrom.get(result.documentId) ?? 0);
    let best = 0;
    for (const [index, candidate] of remaining.entries()) {
      const current = remaining[best];
      if (current && position(candidate) < position(current)) best = index;
    }
    const [next] = remaining.splice(best, 1);
    if (!next || next.tokens > left) continue;
    left -= next.tokens;
    chosen.push(next.result);
    chosenFrom.set(next.result.documentId, (chosenFrom.get(next.result.documentId) ?? 0) + 1);
  }
  return chosen;
}

/** Puts passages of the same document together, in the order of the first one of each document. */
export function tagEvidence(results: SearchResult[]): Evidence[] {
  const byDocument = Map.groupBy(results, ({ documentId }) => documentId);
  return [...byDocument.values()].flat().map((result, index) => ({ ...result, tag: index + 1 }));
}
