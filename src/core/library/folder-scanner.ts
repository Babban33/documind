import { eq } from 'drizzle-orm';
import type { Dirent } from 'node:fs';
import { opendir, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { AppError, type ErrorCode } from '../../shared/errors';
import type { Database } from '../db/database';
import { folders } from '../db/schema';
import type { Job, JobContext, JobHandler } from '../jobs/queue';
import { toFileError, typeFromName } from './file-check';
import type { FoundFile, Importer } from './importer';

/** Files that are stored together, so that a large folder does not block other work. */
const batchSize = 200;

const systemFiles = new Set(['thumbs.db', 'desktop.ini']);

/** Hidden files and the temporary files of office programs are not the user's documents. */
const isIgnored = (name: string) =>
  name.startsWith('.') || name.startsWith('~$') || systemFiles.has(name.toLowerCase());

/** Whether a path is the folder itself or something in it. */
export const isInside = (folder: string, path: string) => {
  const steps = relative(folder, path);
  return steps === '' || !(steps.startsWith('..') || /^([a-z]:|[\\/])/i.test(steps));
};

interface ScannerOptions {
  db: Database;
  importer: Importer;
  /** The application's own files, which must never be imported. */
  ownFolder: string;
}

type Finding = { file: FoundFile; folderId: number } | { path: string; code: ErrorCode };

/** Finds the documents in a folder and everything inside it, and keeps the folder structure. */
export class FolderScanner {
  readonly #options: ScannerOptions;

  constructor(options: ScannerOptions) {
    this.#options = options;
  }

  readonly job: JobHandler = { lane: 'scan', run: (job, context) => this.#scan(job, context) };

  async #scan(job: Job, { signal }: JobContext): Promise<void> {
    const { importer } = this.#options;
    // Windows can name the same folder in a short form.
    const ownFolder = await realpath(this.#options.ownFolder).catch(() => undefined);
    const root = job.payload['path'];
    if (typeof root !== 'string') throw new AppError('INVALID_REQUEST');

    let batch: Finding[] = [];
    const store = async () => {
      const findings = batch;
      batch = [];
      signal.throwIfAborted();
      this.#options.db.transaction(() => {
        for (const finding of findings) {
          if ('file' in finding) importer.addFile(finding.file, finding.folderId);
          else importer.report(finding.path, finding.code);
        }
      });
      // Let the process answer other requests before the next batch.
      await new Promise((resolve) => setImmediate(resolve));
    };
    const note = async (finding: Finding) => {
      if (batch.push(finding) >= batchSize) await store();
    };

    const waiting = [{ path: root, folderId: this.#storeFolder(root, undefined) }];
    for (let folder = waiting.pop(); folder; folder = waiting.pop()) {
      const { path: folderPath, folderId } = folder;
      try {
        for await (const entry of await opendir(folderPath)) {
          const path = join(folderPath, entry.name);
          if (isIgnored(entry.name) || path === ownFolder) continue;
          if (entry.isDirectory()) {
            waiting.push({ path, folderId: this.#storeFolder(path, folderId) });
            continue;
          }
          const finding = await examine(entry, path, root);
          if (finding) await note('code' in finding ? finding : { file: finding, folderId });
        }
      } catch (error) {
        const reason = toFileError(error);
        if (!(reason instanceof AppError)) throw reason;
        await note({ path: folderPath, code: reason.code });
      }
    }
    await store();
  }

  #storeFolder(sourcePath: string, parentId: number | undefined): number {
    const { db } = this.#options;
    // A folder that was added on its own first may now turn out to be part of a larger one.
    const set = parentId === undefined ? { sourcePath } : { parentId };
    const known =
      parentId ??
      db
        .select()
        .from(folders)
        .where(eq(folders.sourcePath, dirname(sourcePath)))
        .get()?.id;
    return db
      .insert(folders)
      .values({ sourcePath, name: basename(sourcePath) || sourcePath, parentId: known ?? null })
      .onConflictDoUpdate({ target: folders.sourcePath, set })
      .returning({ id: folders.id })
      .get().id;
  }
}

/** Describes a file, or explains why it is skipped. Returns nothing for links inside the folder. */
async function examine(
  entry: Dirent,
  path: string,
  root: string,
): Promise<FoundFile | { path: string; code: ErrorCode } | undefined> {
  try {
    if (entry.isSymbolicLink()) {
      // The scan reaches the target of an inside link through its real place.
      return isInside(root, await realpath(path)) ? undefined : { path, code: 'LINK_OUTSIDE' };
    }
    const type = entry.isFile() ? typeFromName(entry.name) : undefined;
    if (!type) return { path, code: 'UNSUPPORTED_TYPE' };
    const { size, mtimeMs } = await stat(path);
    return { path, type, size, modifiedAt: mtimeMs };
  } catch (error) {
    const reason = toFileError(error);
    if (!(reason instanceof AppError)) throw reason;
    return { path, code: reason.code };
  }
}
