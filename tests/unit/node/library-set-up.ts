import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { expect, onTestFinished, vi } from 'vitest';
import { Backups } from '../../../src/core/backup/backups';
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
import type { Model } from '../../../src/core/models/models';
import { Chunking } from '../../../src/core/search/chunking';
import { Embeddings } from '../../../src/core/search/embeddings';
import { Indexing } from '../../../src/core/search/indexing';
import { ExactVectorIndex } from '../../../src/core/search/vector-index';
import type { ExtractionPart } from '../../../src/shared/domain/extraction';
import { temporaryFolder } from './temporary-folder';

interface SetUpOptions {
  /** Without parsers, documents wait after they are stored. */
  parsers?: ParserPool;
  /** Also divides the text into passages. */
  chunks?: boolean;
  /** Also creates vectors, and collects the texts for which it did. */
  embedded?: string[];
  /** Answers `recognise` requests. */
  reader?: RecognitionOptions['reader'];
  pageLimitMs?: number;
  /** Files that are copied at the same time. */
  importLimit?: number;
  onNewFolder?: (folderId: number) => void;
  silenceLimitMs?: number;
  cancelLimitMs?: number;
  /** Keeps the database in a file next to the originals, as in the application. */
  isStored?: boolean;
}

/** A parser that gives one page for each paragraph of a file. `wait` runs before the answer. */
export function pagesParser(wait: () => Promise<void> = () => Promise.resolve()): ParserPool {
  const extract = async (
    { path }: { path: string },
    { onEvent }: { onEvent: (part: ExtractionPart) => void },
  ) => {
    const pages = (await readFile(path, 'utf8')).split('\n\n');
    onEvent({
      progress: 1,
      segments: pages.map((text, index) => ({ text, location: { kind: 'page', page: index + 1 } })),
    });
    await wait();
    return { unitCount: pages.length, pagesToRecognise: [] };
  };
  return {
    get: () =>
      Promise.resolve({
        call: (_method: string, input: never, options: never) => extract(input, options),
      } as never),
    stop: () => Promise.resolve(),
  };
}

/** A library with a real database and content store, and a folder for the user's files. */
export async function setUpLibrary({
  parsers,
  chunks = false,
  embedded,
  reader,
  pageLimitMs = 10_000,
  importLimit = 1,
  onNewFolder = () => undefined,
  isStored = false,
  ...limits
}: SetUpOptions = {}) {
  const folder = temporaryFolder();
  const source = join(folder, 'source');
  await mkdir(source);
  const db = openDatabase({
    file: isStored ? join(folder, 'library.db') : ':memory:',
    migrationsFolder: resolve(import.meta.dirname, '../../../drizzle'),
  });
  const backups = new Backups({
    db,
    store: new ContentStore(join(folder, 'originals')),
    dataFolder: folder,
    queue: () => queue,
  });
  const store = new ContentStore(join(folder, 'originals'));
  await store.prepare();
  const library = new Library(db, store);
  const importer = new Importer({ db, store, queue: () => queue });
  const scanner: FolderScanner = new FolderScanner({
    db,
    importer,
    queue: () => queue,
    ownFolder: join(source, 'own-data'),
    onNewFolder,
  });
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
  const chunking = new Chunking({
    db,
    queue: () => queue,
    onChunked: (documentId, versionId) => {
      chunked(documentId, versionId);
      if (embedded) indexing.add(documentId, versionId);
    },
  });
  const embed = (texts: string[]) => {
    embedded?.push(...texts);
    return Promise.resolve(texts.map((text) => Float32Array.of(text.length, 1)));
  };
  const indexing = new Indexing({
    db,
    queue: () => queue,
    embeddings: new Embeddings({ db, runtime: { embed } }),
    index: new ExactVectorIndex(db),
    chosenModel: () => ({ name: 'plain', hash: 'plain', metadata: { dimensions: 2 } }) as Model,
  });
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
      check: scanner.checkJob,
      import: importer.importJob,
      ...(extraction ? { extract: extraction.job } : {}),
      chunk: chunking.job,
      embed: indexing.embedJob,
      ...(recognition ? { recognise: recognition.job } : {}),
      backup: backups.job,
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
  const close = async () => {
    await queue.stop();
    db.$client.close();
  };
  onTestFinished(close);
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
  /** Looks for changes, as at every start. */
  const look = async () => {
    scanner.lookForAllChanges();
    await settled();
  };
  const documents = () => library.documents({}, 0, 100).items;
  const issues = () =>
    library.issues().map(({ name, error, relatedName }) => [name, error.code, relatedName]);
  return {
    db,
    folder,
    backups,
    source,
    store,
    library,
    importer,
    scanner,
    look,
    queue,
    settled,
    close,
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
