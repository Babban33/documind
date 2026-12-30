import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { inspectModel } from '../../src/ai/inspect';

const folder = resolve(import.meta.dirname, '../../models');

test.for([
  ['Qwen3.5-2B-Q4_K_M.gguf', { kind: 'llm', architecture: 'qwen35', contextLength: 262_144 }],
  ['Qwen3.5-4B-Q4_K_M.gguf', { kind: 'llm', license: 'apache-2.0' }],
  ['nomic-embed-text-v1.5.Q8_0.gguf', { kind: 'embedding', dimensions: 768 }],
  ['bge-reranker-v2-m3-Q4_K_M.gguf', { kind: 'reranker', title: 'Bge M3' }],
] as const)('describes %s', async ([name, expected], { skip }) => {
  const path = resolve(folder, name);
  if (!existsSync(path)) skip();
  expect(await inspectModel(path)).toMatchObject(expected);
});
