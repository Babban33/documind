import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';
import { LlamaProvider } from '../../src/ai/llama-provider';
import { chunks } from '../../src/core/db/schema';
import type { Model } from '../../src/core/models/models';
import { Embeddings } from '../../src/core/search/embeddings';
import { KeywordIndex } from '../../src/core/search/keyword-index';
import { Search } from '../../src/core/search/search';
import { ExactVectorIndex } from '../../src/core/search/vector-index';
import type { SearchMode } from '../../src/shared/domain/search';
import { setUpSearch } from '../unit/node/search-set-up';
import { passages, questions } from './relevance-set';

const folder = resolve(import.meta.dirname, '../../models');
const files = {
  embedding: resolve(folder, 'nomic-embed-text-v1.5.Q8_0.gguf'),
  reranker: resolve(folder, 'bge-reranker-v2-m3-Q4_K_M.gguf'),
};
const isMissing = Object.values(files).some((path) => !existsSync(path));

test.skipIf(isMissing)('hybrid search answers questions and finds exact terms', async () => {
  const { db, library, add } = setUpSearch();
  for (const [name, text] of Object.entries(passages)) add({ name, pages: [text] });

  const provider = new LlamaProvider((error) => console.error(error));
  onTestFinished(() => provider.stop());
  const common = { architecture: 'bert', device: 'cpu', contextSize: 512, threads: 0 } as const;
  await provider.load({ kind: 'embedding', path: files.embedding, ...common });
  await provider.load({ kind: 'reranker', path: files.reranker, ...common });

  const model = {
    hash: 'nomic',
    name: 'nomic-embed-text-v1.5.Q8_0',
    metadata: { title: null },
  } as Model;
  const vectors = new ExactVectorIndex(db);
  const embeddings = new Embeddings({
    db,
    runtime: { embed: (texts) => provider.embed(texts) },
  });
  vectors.prepare(model.hash, 768);
  const stored = db.select({ hash: chunks.hash, text: chunks.text }).from(chunks).all();
  await embeddings.store(model, stored, { priority: 'background' });

  let reranks = false;
  const search = new Search({
    db,
    library,
    keywords: new KeywordIndex(db),
    vectors,
    embeddings,
    modelByHash: () => model,
    runtime: { rank: (query, texts) => provider.rank(query, texts) },
    reranks: () => reranks,
    onFailed: (error) => {
      throw error;
    },
  });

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
  reranks = true;
  table['reranked, meaning'] = await measure('hybrid', 'meaning');
  table['reranked, exact'] = await measure('hybrid', 'exact');
  console.table(table);

  const value = (name: string) => table[name] ?? { first: 0, firstFive: 0 };
  expect(value('hybrid, meaning').firstFive).toBeGreaterThanOrEqual(0.9);
  expect(value('hybrid, exact').first).toBeGreaterThanOrEqual(0.9);
  expect(value('hybrid, meaning').firstFive).toBeGreaterThan(value('keyword, meaning').firstFive);
});
