import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { onTestFinished } from 'vitest';
import { LlamaProvider } from '../../src/ai/llama-provider';
import { chunks } from '../../src/core/db/schema';
import type { Model } from '../../src/core/models/models';
import { Embeddings } from '../../src/core/search/embeddings';
import { KeywordIndex } from '../../src/core/search/keyword-index';
import { Search } from '../../src/core/search/search';
import { ExactVectorIndex } from '../../src/core/search/vector-index';
import type { ModelKind } from '../../src/shared/domain/models';
import { setUpSearch } from '../unit/node/search-set-up';

const folder = resolve(import.meta.dirname, '../../models');
/** Another language model can be tested with, for example, `DOCUMIND_TEST_LLM=Qwen3.5-4B-Q4_K_M`. */
const llm = process.env['DOCUMIND_TEST_LLM'] ?? 'Qwen3.5-2B-Q4_K_M';
const models = {
  llm: { file: `${llm}.gguf`, architecture: 'qwen35', contextSize: 8192 },
  embedding: { file: 'nomic-embed-text-v1.5.Q8_0.gguf', architecture: 'bert', contextSize: 2048 },
  reranker: { file: 'bge-reranker-v2-m3-Q4_K_M.gguf', architecture: 'bert', contextSize: 512 },
};

export const hasModels = (...kinds: ModelKind[]) =>
  kinds.every((kind) => existsSync(resolve(folder, models[kind].file)));

/** A library that is searched with real models. Each entry becomes a document with one page. */
export async function setUpRealLibrary(
  documents: Record<string, string | string[]>,
  kinds: ModelKind[],
) {
  const { db, library, add, setPages } = setUpSearch();
  const documentIds: Record<string, number> = {};
  for (const [name, pages] of Object.entries(documents)) {
    documentIds[name] = add({ name, pages: typeof pages === 'string' ? [pages] : pages });
  }
  const provider = new LlamaProvider((error) => console.error(error));
  onTestFinished(() => provider.stop());
  for (const kind of kinds) {
    const { file, ...rest } = models[kind];
    await provider.load({ kind, path: resolve(folder, file), device: 'cpu', threads: 0, ...rest });
  }

  const model = { hash: 'nomic', name: 'nomic-embed', metadata: {} } as Model;
  const vectors = new ExactVectorIndex(db);
  const embeddings = new Embeddings({ db, runtime: { embed: (texts) => provider.embed(texts) } });
  vectors.prepare(model.hash, 768);
  const stored = db.select({ hash: chunks.hash, text: chunks.text }).from(chunks).all();
  await embeddings.store(model, stored, { priority: 'background' });

  const options = { reranks: false };
  const search = new Search({
    db,
    library,
    keywords: new KeywordIndex(db),
    vectors,
    embeddings,
    modelByHash: () => model,
    runtime: { rank: (query, texts) => provider.rank(query, texts) },
    reranks: () => options.reranks,
    onFailed: (error) => {
      throw error;
    },
  });
  return { db, library, provider, search, options, documentIds, setPages };
}
