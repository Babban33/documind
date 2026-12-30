import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { once } from 'node:events';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { ContentStore } from '../../../src/core/db/content-store';
import { temporaryFolder } from './temporary-folder';

async function setUp() {
  const folder = temporaryFolder();
  const store = new ContentStore(join(folder, 'content'));
  await store.prepare();
  const write = (name: string, content: string) => {
    const path = join(folder, name);
    writeFileSync(path, content);
    return path;
  };
  return { folder, store, write };
}

test('stores identical files once and leaves the originals alone', async () => {
  const { store, write } = await setUp();
  const [first, second] = [write('a.txt', 'same'), write('b.txt', 'same')];

  const stored = await store.add(first);
  expect(await store.add(second)).toEqual(stored);

  expect(stored).toEqual({ hash: createHash('sha256').update('same').digest('hex'), size: 4 });
  expect(await store.list()).toEqual([stored.hash]);
  expect(readFileSync(first, 'utf8')).toBe('same');
  expect(readFileSync(second, 'utf8')).toBe('same');
});

test('protects stored files from changes but can remove them', async () => {
  const { store, write } = await setUp();
  const { hash } = await store.add(write('a.txt', 'content'));

  expect(() => writeFileSync(store.pathOf(hash), 'changed')).toThrow();
  await store.remove(hash);
  expect(existsSync(store.pathOf(hash))).toBe(false);
});

test('leaves nothing behind when a copy fails or is cancelled', async () => {
  const { folder, store, write } = await setUp();
  await expect(store.add(join(folder, 'missing.txt'))).rejects.toThrow();
  await expect(store.add(write('a.txt', 'x'), AbortSignal.abort())).rejects.toThrow();
  expect(readdirSync(join(folder, 'content/incoming'))).toEqual([]);
  expect(await store.list()).toEqual([]);
});

/** Makes a file unreadable for a moment, as a virus scanner does on Windows. */
async function lockForAMoment(path: string): Promise<void> {
  if (process.platform !== 'win32') {
    chmodSync(path, 0o000);
    setTimeout(() => chmodSync(path, 0o600), 300);
    return;
  }
  const script =
    "$file = [IO.File]::Open($env:LOCKED, 'Open', 'Read', 'None'); 'locked'; Start-Sleep -Milliseconds 300; $file.Close()";
  const env = { ...process.env, LOCKED: path };
  const program = spawn('powershell', ['-NoProfile', '-Command', script], { env });
  await once(program.stdout, 'data');
}

test('waits for a file that another program has locked for a moment', async () => {
  const { store, write } = await setUp();
  const path = write('a.txt', 'content');
  await lockForAMoment(path);
  expect(() => readFileSync(path)).toThrow();

  const { hash } = await store.add(path);
  expect(readFileSync(store.pathOf(hash), 'utf8')).toBe('content');
});

test('rejects a hash that could point outside the store', async () => {
  const { store } = await setUp();
  expect(() => store.pathOf('../../secret')).toThrow();
});

test('keeps a file that is added while the folders are still being prepared', async () => {
  const folder = temporaryFolder();
  mkdirSync(join(folder, 'content/incoming'), { recursive: true });
  writeFileSync(join(folder, 'content/incoming/leftover'), 'half a file');
  writeFileSync(join(folder, 'a.txt'), 'content');
  const store = new ContentStore(join(folder, 'content'));

  const preparing = store.prepare();
  const { hash } = await store.add(join(folder, 'a.txt'));
  await preparing;

  expect(await store.list()).toEqual([hash]);
  expect(readdirSync(join(folder, 'content/incoming'))).toEqual([]);
});
