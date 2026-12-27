import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { expect, onTestFinished, vi } from 'vitest';
import { ContentStore } from '../../../src/core/db/content-store';
import { openDatabase } from '../../../src/core/db/database';
import { jobs } from '../../../src/core/db/schema';
import { JobQueue } from '../../../src/core/jobs/queue';
import {
  Extraction,
  type ExtractionOptions,
  type ParserPool,
} from '../../../src/core/library/extraction';
import { FolderScanner } from '../../../src/core/library/folder-scanner';
import { Importer } from '../../../src/core/library/importer';
import { Library } from '../../../src/core/library/library';
import { Recognition, type RecognitionOptions } from '../../../src/core/library/recognition';
import { Chunking } from '../../../src/core/search/chunking';
import { temporaryFolder } from './temporary-folder';

interface SetUpOptions {
  /** Without parsers, documents wait after they are stored. */
  parsers?: ParserPool;
  /** Also divides the text into passages. */
  chunks?: boolean;
  /** Answers `recognise` requests. */
  reader?: RecognitionOptions['reader'];
  pageLimitMs?: number;
  /** Files that are copied at the same time. */
  importLimit?: number;
  silenceLimitMs?: number;
  cancelLimitMs?: number;
}

/** A library with a real database and content store, and a folder for the user's files. */
export async function setUpLibrary({
  parsers,
  chunks = false,
  reader,
  pageLimitMs = 10_000,
  importLimit = 1,
  ...limits
}: SetUpOptions = {}) {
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
  const extracted = vi.fn<ExtractionOptions['onExtracted']>();
  const extraction =
    parsers &&
    new Extraction({
      db,
      store,
      parsers,
      onExtracted: (documentId, versionId, result) => {
        extracted(documentId, versionId, result);
        if (chunks) chunking.add(documentId, versionId, 'extracted');
      },
      ...limits,
    });
  const chunked = vi.fn<(documentId: number, versionId: number) => void>();
  const chunking = new Chunking({ db, queue: () => queue, onChunked: chunked });
  const recognised = vi.fn<RecognitionOptions['onRecognised']>();
  const recognition =
    reader &&
    new Recognition({
      db,
      store,
      languages: () => Promise.resolve([]),
      reader,
      onRecognised: recognised,
      onPageFailed: () => undefined,
      pageLimitMs,
    });
  const queue: JobQueue = new JobQueue({
    db,
    handlers: {
      scan: scanner.job,
      import: importer.importJob,
      ...(extraction ? { extract: extraction.job } : {}),
      chunk: chunking.job,
      ...(recognition ? { recognise: recognition.job } : {}),
      cleanup: { lane: 'files', run: () => library.removeUnusedContent() },
    },
    laneLimit: (lane) => (lane === 'files' ? importLimit : 1),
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
          .filter(
            ({ kind, status }) => (parsers || kind !== 'extract') && /queued|running/.test(status),
          );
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
  return {
    db,
    source,
    store,
    library,
    importer,
    queue,
    settled,
    write,
    add,
    documents,
    issues,
    extracted,
    recognised,
    chunking,
    chunked,
  };
}
