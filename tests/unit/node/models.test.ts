import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';
import { ContentStore } from '../../../src/core/db/content-store';
import { openDatabase } from '../../../src/core/db/database';
import { Models } from '../../../src/core/models/models';
import type { ModelFacts, ModelKind } from '../../../src/shared/domain/models';
import { defaultSettings } from '../../../src/shared/domain/settings';
import { AppError } from '../../../src/shared/errors';
import { temporaryFolder } from './temporary-folder';

const gb = 1024 ** 3;

/** Test files contain their kind and size, for example "llm 2". */
async function inspect(path: string): Promise<ModelFacts> {
  const [kind, weights] = (await readFile(path, 'utf8')).split(' ');
  if (kind === 'crash') throw new AppError('UNAVAILABLE');
  if (!weights) throw new AppError('MODEL_INVALID');
  return {
    kind: kind as ModelKind,
    architecture: 'test',
    title: null,
    license: null,
    contextLength: 4096,
    dimensions: 8,
    needs: {
      weights: Number(weights) * gb,
      contexts: [{ size: 2048, memory: 0.1 * gb }],
    },
  };
}

async function setUp(files: Record<string, string>, memoryInUse = { main: 0, gpu: 0 }) {
  const root = temporaryFolder();
  const folder = join(root, 'own');
  await mkdir(join(folder, 'more'), { recursive: true });
  for (const [name, content] of Object.entries(files)) await writeFile(join(folder, name), content);

  const db = openDatabase({
    file: ':memory:',
    migrationsFolder: resolve(import.meta.dirname, '../../../drizzle'),
  });
  onTestFinished(() => void db.$client.close());
  const store = new ContentStore(join(root, 'store'));
  await store.prepare();
  const unload = vi.fn(() => Promise.resolve());
  const models = new Models({
    db,
    store,
    inspect,
    unload,
    memoryInUse: () => memoryInUse,
    detectHardware: () =>
      Promise.resolve({
        os: 'Test',
        processor: 'Test',
        threads: 4,
        memory: { total: 16 * gb, free: 8 * gb },
        freeDisk: 100 * gb,
        gpu: null,
      }),
    settings: () => defaultSettings,
  });
  const states = async () =>
    Object.fromEntries((await models.list()).map(({ name, state }) => [name, state]));
  return { folder, models, store, unload, states };
}

test('adds every model in a folder and explains what it left out', async () => {
  const { folder, models, states } = await setUp({
    'small.gguf': 'llm 2',
    'medium.gguf': 'llm 3',
    'large.gguf': 'llm 9',
    'giant.gguf': 'llm 40',
    'broken.gguf': 'nonsense',
    'hostile.gguf': 'crash',
    'notes.txt': 'llm 1',
    'more/embed.GGUF': 'embedding 0.1',
  });
  const { added, rejected } = await models.add([folder], false);
  expect(added.sort()).toEqual(['embed', 'giant', 'large', 'medium', 'small']);
  const message = 'This is not a complete GGUF model file.';
  expect(rejected).toEqual([
    { name: 'broken', message },
    { name: 'hostile', message },
  ]);
  expect(await states()).toEqual({
    embed: 'fits',
    giant: 'too-large',
    large: 'memory-low',
    medium: 'fits',
    small: 'fits',
  });
  // The largest one that runs comfortably.
  expect(models.default('llm')?.name).toBe('medium');
  expect(models.default('embedding')?.name).toBe('embed');
  expect(() => models.require('reranker')).toThrow(new AppError('MODEL_NONE'));
});

test('never deletes the file of the user', async () => {
  const { folder, models, store, unload } = await setUp({ 'a.gguf': 'llm 1', 'b.gguf': 'llm 2' });
  await models.add([join(folder, 'a.gguf')], false);
  await models.add([join(folder, 'b.gguf')], true);
  const [first, second] = await models.list();
  if (!first || !second) throw new Error('The models were not added');
  expect([first.managed, second.managed]).toEqual([false, true]);
  expect(await store.list()).toHaveLength(1);

  await models.remove(first.id);
  expect(models.default('llm')?.name).toBe('b');
  await models.remove(second.id);
  expect(unload).toHaveBeenCalledTimes(2);
  expect(await models.list()).toEqual([]);
  expect(await store.list()).toEqual([]);
  expect(existsSync(join(folder, 'a.gguf'))).toBe(true);
  expect(existsSync(join(folder, 'b.gguf'))).toBe(true);
});

test('uses a copy after the original is gone', async () => {
  const { folder, models, states } = await setUp({ 'a.gguf': 'llm 1', 'b.gguf': 'llm 2' });
  await models.add([folder], false);
  await models.add([join(folder, 'a.gguf')], true);
  expect(await models.list()).toHaveLength(2);
  await rm(join(folder, 'a.gguf'));
  await writeFile(join(folder, 'b.gguf'), 'llm 2 with other content');
  expect(await states()).toEqual({ a: 'fits', b: 'missing' });

  const [, changed] = await models.list();
  models.setDefault(changed?.id ?? 0);
  expect(() => models.require('llm')).toThrow(new AppError('MODEL_MISSING'));
  await models.add([join(folder, 'b.gguf')], false);
  expect(await states()).toEqual({ a: 'fits', b: 'fits' });
});

test('does not count the memory of loaded models as used', async () => {
  const files = { 'large.gguf': 'llm 9' };
  const idle = await setUp(files);
  await idle.models.add([idle.folder], false);
  expect(await idle.states()).toEqual({ large: 'memory-low' });

  const loaded = await setUp(files, { main: 3 * gb, gpu: 0 });
  await loaded.models.add([loaded.folder], false);
  expect(await loaded.states()).toEqual({ large: 'fits' });
});
