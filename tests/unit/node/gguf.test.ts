import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { readGgufHeader } from '../../../src/ai/gguf';
import { inspectModel } from '../../../src/ai/inspect';
import { buildGguf, ggufText, uint64 } from './gguf-builder';
import { temporaryFolder } from './temporary-folder';

async function save(content: Buffer): Promise<string> {
  const path = join(temporaryFolder(), 'model.gguf');
  await writeFile(path, content);
  return path;
}
const type = (value: number) => Buffer.from([value, 0, 0, 0]);
const entry = (...parts: Buffer[]) => Buffer.concat([ggufText('key'), ...parts]);

const metadata = {
  'general.architecture': 'llama',
  'general.name': 'Tiny',
  'general.license': 'mit',
  'llama.context_length': 1024,
  'llama.embedding_length': 16,
  'llama.block_count': 1,
  'llama.attention.head_count': 1,
  'tokenizer.ggml.tokens': ['a', 'b', 'c'],
};

test('reads the values of a header', async () => {
  const header = await readGgufHeader(await save(buildGguf({ metadata })));
  expect(header.metadata.get('general.name')).toBe('Tiny');
  expect(header.metadata.get('llama.context_length')).toBe(1024);
  expect(header.metadata.has('tokenizer.ggml.tokens')).toBe(false);
  expect(header.dataStart + 64).toBe(header.size);
});

const huge = uint64(2n ** 63n);
test.each([
  ['an empty file', Buffer.alloc(0)],
  ['another type of file', Buffer.from('%PDF-1.7 and more content')],
  ['a file that ends in the header', buildGguf({ metadata }).subarray(0, 150)],
  ['a file without its weights', buildGguf({ metadata, weights: 0 })],
  ['no tensors', buildGguf({ tensorCount: 0 })],
  ['an extreme number of tensors', buildGguf({ tensorCount: 2n ** 62n })],
  ['an extreme number of entries', buildGguf({ entryCount: 2n ** 62n })],
  ['weights outside the file', buildGguf({ offset: 4096 })],
  ['an extremely long text', buildGguf({ rawEntry: entry(type(8), huge) })],
  ['an extremely long name', buildGguf({ rawEntry: Buffer.concat([huge, type(8)]) })],
  ['an extremely long list', buildGguf({ rawEntry: entry(type(9), type(4), huge) })],
  ['a long list of texts', buildGguf({ rawEntry: entry(type(9), type(8), uint64(500_000_000)) })],
  ['a list of lists', buildGguf({ rawEntry: entry(type(9), type(9), uint64(1)) })],
  ['an unknown type of value', buildGguf({ rawEntry: entry(type(77)) })],
  ['an alignment of zero', buildGguf({ metadata: { 'general.alignment': 0 } })],
])('rejects %s', async (_name, content) => {
  await expect(readGgufHeader(await save(content))).rejects.toMatchObject({
    code: 'MODEL_INVALID',
  });
});

test('describes a model', async () => {
  const facts = await inspectModel(await save(buildGguf({ metadata })));
  expect(facts).toMatchObject({
    kind: 'llm',
    architecture: 'llama',
    title: 'Tiny',
    license: 'mit',
    contextLength: 1024,
    needs: { weights: 64, contexts: [{ size: 1024 }] },
  });
  const embedding = { ...metadata, 'llama.pooling_type': 1 };
  expect(await inspectModel(await save(buildGguf({ metadata: embedding })))).toMatchObject({
    kind: 'embedding',
  });
});

test.each([
  ['MODEL_UNSUPPORTED', { 'general.architecture': 'unheard-of' }],
  ['MODEL_UNSUPPORTED', { ...metadata, 'general.type': 'mmproj' }],
  ['MODEL_SPLIT', { ...metadata, 'split.count': 3 }],
  ['MODEL_INVALID', { 'general.name': 'No architecture' }],
])('explains why it cannot use a file: %s', async (code, values) => {
  await expect(inspectModel(await save(buildGguf({ metadata: values })))).rejects.toMatchObject({
    code,
  });
});
