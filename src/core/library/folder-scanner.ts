import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Dirent } from 'node:fs';
import { readdir, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { AppError, type ErrorCode } from '../../shared/errors';
import type { Database } from '../db/database';
import { documents, folders, skippedFiles } from '../db/schema';
import type { JobContext, JobHandler, JobQueue } from '../jobs/queue';
import { toFileError, typeFromName } from './file-check';
import type { FoundFile, Importer } from './importer';
import { folderWithDescendants } from './library';
import { isGone, noteMissingDocuments, removeLostFolder } from './missing-files';

/** Files that are stored together, so that a large folder does not block other work. */
const batchSize = 200;

const systemFiles = new Set(['thumbs.db', 'desktop.ini']);

/** Hidden files and the temporary files of office programs are not the user's documents. */
export const isIgnored = (name: string) =>
  name.startsWith('.') || name.startsWith('~$') || systemFiles.has(name.toLowerCase());

/** Whether a path is the folder itself or something in it. */
export const isInside = (folder: string, path: string) => {
  const steps = relative(folder, path);
  return steps === '' || !(steps.startsWith('..') || /^([a-z]:|[\\/])/i.test(steps));
};

interface ScannerOptions {
  db: Database;
  importer: Importer;
  queue: () => JobQueue;
  /** The application's own files, which must never be imported. */
  ownFolder: string;
  /** Called when a person added a folder that the library did not have. */
  onNewFolder?: (folderId: number) => void;
}

type Finding = { file: FoundFile; folderId: number } | { path: string; code: ErrorCode };

/** Finds the documents in a folder and everything inside it, and keeps the folder structure. */
export class FolderScanner {
  readonly #options: ScannerOptions;

  constructor(options: ScannerOptions) {
    this.#options = options;
  }

  readonly job: JobHandler = {
    lane: 'scan',
    run: async ({ payload: { path, onlyChanges } }, context) => {
      if (typeof path !== 'string') throw new AppError('INVALID_REQUEST');
      if (onlyChanges === true) await this.#scanChanges(path, context);
      else await this.#scan(path, false, context);
    },
  };

  /** Looks at the documents that were added without their folder. */
  readonly checkJob: JobHandler = {
    lane: 'scan',
    run: async (_job, { signal }) => {
      const { db, importer } = this.#options;
      await noteMissingDocuments(db, isNull(documents.folderId), signal);
      const present = db
        .select({ path: documents.sourcePath, type: documents.type })
        .from(documents)
        .where(and(isNull(documents.folderId), eq(documents.sourceMissing, false)))
        .all();
      for (const { path, type } of present) {
        const details = await stat(path).catch(() => undefined);
        signal.throwIfAborted();
        if (!details?.isFile()) continue;
        const file = { path, type, size: details.size, modifiedAt: details.mtimeMs };
        importer.addFile(file, null, { onlyChanges: true });
      }
    },
  };

  /** Queues a search for new, changed and deleted files in the whole library. */
  lookForAllChanges(): void {
    const { db, queue } = this.#options;
    const outermost = db.select().from(folders).where(isNull(folders.parentId)).all();
    for (const { sourcePath } of outermost) this.lookForChanges(sourcePath);
    queue().add({ kind: 'check', key: 'check' });
  }

  /** Does the same in one place, starting from the closest folder that the library knows. */
  lookForChanges(place: string): void {
    const path = this.#idOf(place) === undefined ? dirname(place) : place;
    if (path === place) {
      const payload = { path, onlyChanges: true };
      this.#options.queue().add({ kind: 'scan', key: `changes:${path}`, payload });
    } else if (dirname(path) !== path) {
      this.lookForChanges(path);
    }
  }

  async #scanChanges(path: string, context: JobContext): Promise<void> {
    const { db } = this.#options;
    const folderId = this.#idOf(path);
    if (folderId === undefined) return;
    const inside = folderWithDescendants(folderId);
    // Comes first, so that another file with the content of a missing one can take its place.
    await noteMissingDocuments(db, sql`${documents.folderId} IN ${inside}`, context.signal);
    if (!(await isGone(path))) await this.#scan(path, true, context);
    const known = db
      .select({ id: folders.id })
      .from(folders)
      .where(sql`${folders.id} IN ${inside}`)
      .all();
    for (const { id } of known) await removeLostFolder(db, id);
  }

  #idOf(path: string): number | undefined {
    return this.#options.db.select().from(folders).where(eq(folders.sourcePath, path)).get()?.id;
  }

  async #scan(root: string, onlyChanges: boolean, { signal }: JobContext): Promise<void> {
    const { db, importer } = this.#options;
    // Windows can name the same folder in a short form.
    const ownFolder = await realpath(this.#options.ownFolder).catch(() => undefined);

    let batch: Finding[] = [];
    const store = async () => {
      const findings = batch;
      batch = [];
      signal.throwIfAborted();
      db.transaction(() => {
        for (const finding of findings) {
          if ('file' in finding) {
            importer.addFile(finding.file, finding.folderId, { onlyChanges });
          } else if (!onlyChanges) {
            // The user knows about these files since the folder was added.
            importer.report(finding.path, finding.code);
          }
        }
      });
      // Let the process answer other requests before the next batch.
      await new Promise((resolve) => setImmediate(resolve));
    };
    const note = async (finding: Finding) => {
      if (batch.push(finding) >= batchSize) await store();
    };

    const isNew = this.#idOf(root) === undefined;
    const waiting = [{ path: root, folderId: this.#storeFolder(root, undefined) }];
    if (isNew) waiting.forEach(({ folderId }) => this.#options.onNewFolder?.(folderId));
    for (const { path: folderPath, folderId } of waiting) {
      try {
        // The system can list files in any order. A fixed one decides which of two equal files is
        // the document, and which one is reported as its copy.
        const entries = await readdir(folderPath, { withFileTypes: true });
        entries.sort((a, b) => (a.name < b.name ? -1 : 1));
        for (const entry of entries) {
          const path = join(folderPath, entry.name);
          if (isIgnored(entry.name) || path === ownFolder) continue;
          if (entry.isDirectory()) {
            if (onlyChanges && this.#wasRemoved(path)) continue;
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

  #wasRemoved(path: string): boolean {
    const where = and(eq(skippedFiles.sourcePath, path), eq(skippedFiles.removed, true));
    return this.#options.db.select().from(skippedFiles).where(where).get() !== undefined;
  }

  #storeFolder(sourcePath: string, parentId: number | undefined): number {
    const { db } = this.#options;
    db.delete(skippedFiles).where(eq(skippedFiles.sourcePath, sourcePath)).run();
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
