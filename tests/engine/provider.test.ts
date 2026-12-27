import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { LlamaProvider } from '../../src/ai/llama-provider';
import { testProvider } from '../unit/node/provider-contract';

const folder = resolve(import.meta.dirname, '../../models');
const models = {
  llm: { path: resolve(folder, 'Qwen3.5-2B-Q4_K_M.gguf'), architecture: 'qwen35' },
  embedding: { path: resolve(folder, 'nomic-embed-text-v1.5.Q8_0.gguf'), architecture: 'nomic' },
  reranker: { path: resolve(folder, 'bge-reranker-v2-m3-Q4_K_M.gguf'), architecture: 'bert' },
};

testProvider({
  name: 'llama.cpp with real models',
  models,
  create: () => new LlamaProvider((error) => console.error(error)),
  skip: Object.values(models).some(({ path }) => !existsSync(path)),
});
