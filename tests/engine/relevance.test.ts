import { expect, test } from 'vitest';
import type { SearchMode } from '../../src/shared/domain/search';
import { hasModels, setUpRealLibrary } from './library';
import { passages, questions } from './relevance-set';

test.skipIf(!hasModels('embedding', 'reranker'))(
  'hybrid search answers questions and finds exact terms',
  async () => {
    const { search, options } = await setUpRealLibrary(passages, ['embedding', 'reranker']);

    /** How often the right passage is first, and how often it is among the first five. */
    const measure = async (mode: SearchMode, kind: 'meaning' | 'exact') => {
      const asked = questions.filter(([, , wanted]) => wanted === kind);
      let first = 0;
      let firstFive = 0;
      for (const [query, answer] of asked) {
        const { results } = await search.run({ query, filter: {}, limit: 5, mode });
        const position = results.findIndex(({ documentName }) => documentName === answer);
        if (position === 0) first += 1;
        if (position !== -1) firstFive += 1;
      }
      return { first: first / asked.length, firstFive: firstFive / asked.length };
    };

    const table: Record<string, { first: number; firstFive: number }> = {};
    for (const mode of ['keyword', 'semantic', 'hybrid'] as const) {
      for (const kind of ['meaning', 'exact'] as const) {
        table[`${mode}, ${kind}`] = await measure(mode, kind);
      }
    }
    options.reranks = true;
    table['reranked, meaning'] = await measure('hybrid', 'meaning');
    table['reranked, exact'] = await measure('hybrid', 'exact');
    console.table(table);

    const value = (name: string) => table[name] ?? { first: 0, firstFive: 0 };
    expect(value('hybrid, meaning').firstFive).toBeGreaterThanOrEqual(0.9);
    expect(value('hybrid, exact').first).toBeGreaterThanOrEqual(0.9);
    expect(value('hybrid, meaning').firstFive).toBeGreaterThan(value('keyword, meaning').firstFive);
  },
);
