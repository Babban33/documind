/**
 * Joins several orders of the same kind of thing. What is near the top of more than one order comes
 * first. Only positions count, because the scores of different kinds of search cannot be compared.
 * See Cormack et al., "Reciprocal Rank Fusion", which also recommends the constant.
 */
export function fuse(orders: number[][], constant = 60): number[] {
  const scores = new Map<number, number>();
  for (const order of orders) {
    for (const [position, id] of order.entries()) {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (constant + position + 1));
    }
  }
  return [...scores].sort(([, a], [, b]) => b - a).map(([id]) => id);
}
