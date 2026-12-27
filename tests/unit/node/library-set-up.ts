import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { expect, onTestFinished, vi } from 'vitest';
import { ContentStore } from '../../../src/core/db/content-store';
import { openDatabase } from '../../../src/core/db/database';
import { jobs } from '../../../src/core/db/schema';
import { JobQueue } from '../../../src/core/jobs/queue';
import { FolderScanner } from '../../../src/core/library/folder-scanner';
import { Importer } from '../../../src/core/library/importer';
import { Library } from '../../../src/core/library/library';
import { temporaryFolder } from './temporary-folder';

/** A library with a real database and content store, and a folder for the user's files. */
export async function setUpLibrary() {
  const folder = temporaryFolder();
  const source = join(folder, 'source');
  await mkdir(source);
  const db = openDatabase({
    file: ':memory:',
    migrationsFolder: resolve(import.meta.dirname, '../../../drizzle'),
  });
  const store = new ContentStore(join(folder, 'originals'));
  await store.prepare();
  const library = new Library(db, store);
  const importer = new Importer({ db, store, queue: () => queue });
  const scanner = new FolderScanner({ db, importer, ownFolder: join(source, 'own-data') });
  const queue: JobQueue = new JobQueue({
    db,
    handlers: {
      scan: scanner.job,
      import: importer.importJob,
      cleanup: { lane: 'files', run: () => library.removeUnusedContent() },
    },
    laneLimit: () => 1,
    onChange: () => undefined,
    onUnexpectedError: (_job, error) => {
      throw error;
    },
    retryDelayMs: 1,
  });
  queue.start();
  onTestFinished(async () => {
    await queue.stop();
    db.$client.close();
  });
  const settled = () =>
    vi.waitFor(
      () => {
        const active = db
          .select()
          .from(jobs)
          .all()
          .filter(({ kind, status }) => kind !== 'extract' && /queued|running/.test(status));
        expect(active).toEqual([]);
      },
      { timeout: 20_000 },
    );
  const write = async (name: string, content: string | Buffer) => {
    const path = join(source, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
    return path;
  };
  const add = async (...paths: string[]) => {
    const result = await importer.importPaths(paths);
    await settled();
    return result;
  };
  const documents = () => library.documents({}, 0, 100).items;
  const issues = () =>
    library.issues().map(({ name, error, relatedName }) => [name, error.code, relatedName]);
  return { db, source, store, library, importer, queue, settled, write, add, documents, issues };
}
