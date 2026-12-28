import { readdir, rm, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { asc, eq, inArray } from 'drizzle-orm';
import { restoreFolders } from '../../node-shared/restore-folders';
import type { StorageUse, StoredPart } from '../../shared/domain/storage';
import { type Database, updateCopiesFolder } from '../db/database';
import {
  blobs,
  citations,
  comparisons,
  documentVersions,
  models,
  summaries,
  summarySources,
} from '../db/schema';

/** The versions that a summary of the latest changes compares. */
const newestKept = 2;

/** Measures what DocuMind keeps on this computer, and removes what nothing needs. */
export class Storage {
  readonly #db: Database;
  readonly #dataFolder: string;

  constructor(db: Database, dataFolder: string) {
    this.#db = db;
    this.#dataFolder = dataFolder;
  }

  async measure(): Promise<StorageUse> {
    const folder = this.#dataFolder;
    const versions = this.#versions();
    // Equal files are stored once, so each one counts once.
    const filesOf = (chosen: typeof versions) =>
      new Map(chosen.map(({ hash, size }) => [hash, size]));
    const current = filesOf(versions.filter(({ isNewest }) => isNewest));
    /** The size of the files that only these versions use. */
    const measureOnly = (isChosen: (version: (typeof versions)[number]) => boolean): StoredPart => {
      const chosen = versions.filter(isChosen);
      const others = filesOf(versions.filter((version) => !isChosen(version)));
      const files = [...filesOf(chosen)].filter(([hash]) => !others.has(hash));
      return { count: chosen.length, size: sum(files.map(([, size]) => size)) };
    };
    const copied = this.#db.select().from(models).where(eq(models.managed, true)).all();
    const [{ bavail, bsize }, database, languages, updateCopies, previous] = await Promise.all([
      statfs(folder),
      Promise.all(['library.db', 'library.db-wal'].map((name) => fileSize(join(folder, name)))),
      folderSize(join(folder, 'languages')),
      folderSize(join(folder, updateCopiesFolder)),
      folderSize(join(folder, restoreFolders.previous)),
    ]);
    return {
      folder,
      freeDisk: bavail * bsize,
      documents: { count: current.size, size: sum(current.values()) },
      oldVersions: measureOnly(({ isNewest }) => !isNewest),
      unusedVersions: measureOnly(({ isNeeded }) => !isNeeded),
      database: sum(database),
      models: { count: copied.length, size: sum(copied.map(({ size }) => size)) },
      languages,
      updateCopies,
      previous,
    };
  }

  /**
   * Deletes earlier versions, except those that an answer, a summary or a comparison refers to.
   * The stored files are deleted when unused content is removed.
   */
  removeUnusedVersions(): void {
    const unused = this.#versions()
      .filter(({ isNeeded }) => !isNeeded)
      .map(({ id }) => id);
    this.#db.transaction((tx) => {
      for (let start = 0; start < unused.length; start += 500) {
        tx.delete(documentVersions)
          .where(inArray(documentVersions.id, unused.slice(start, start + 500)))
          .run();
      }
    });
  }

  async removeUpdateCopies(): Promise<void> {
    await rm(join(this.#dataFolder, updateCopiesFolder), { recursive: true, force: true });
  }

  async removePrevious(): Promise<void> {
    const folder = join(this.#dataFolder, restoreFolders.previous);
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  }

  #versions() {
    const rows = this.#db
      .select({
        id: documentVersions.id,
        documentId: documentVersions.documentId,
        number: documentVersions.number,
        hash: documentVersions.blobHash,
        size: blobs.size,
      })
      .from(documentVersions)
      .innerJoin(blobs, eq(blobs.hash, documentVersions.blobHash))
      .orderBy(asc(documentVersions.documentId), asc(documentVersions.number))
      .all();
    const referred = this.#referredVersions();
    return [...Map.groupBy(rows, ({ documentId }) => documentId).values()].flatMap((versions) =>
      versions.map((version, index) => ({
        ...version,
        isNewest: index === versions.length - 1,
        isNeeded:
          index >= versions.length - newestKept ||
          referred.has(keyOf(version.documentId, version.number)),
      })),
    );
  }

  /** The versions that stored texts name as their source. */
  #referredVersions(): Set<string> {
    const db = this.#db;
    const { documentId, versionNumber } = citations;
    const compared = db.select({ rows: comparisons.rows }).from(comparisons).all();
    const sources = [
      ...db.select({ documentId, versionNumber }).from(citations).all(),
      ...db.select().from(summarySources).all(),
      ...db
        .select({ citations: summaries.citations })
        .from(summaries)
        .all()
        .flatMap((summary) => summary.citations),
      ...compared.flatMap(({ rows }) =>
        rows.flatMap(({ findings }) => findings.flatMap((finding) => finding?.source ?? [])),
      ),
    ];
    return new Set(sources.map((source) => keyOf(source.documentId ?? 0, source.versionNumber)));
  }
}

const keyOf = (documentId: number, number: number) => `${documentId} ${number}`;

const sum = (sizes: Iterable<number>) => [...sizes].reduce((total, size) => total + size, 0);

const fileSize = (path: string) =>
  stat(path).then(
    ({ size }) => size,
    () => 0,
  );

async function folderSize(folder: string): Promise<StoredPart> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
  const files = entries.filter((entry) => entry.isFile());
  const sizes = await Promise.all(files.map((file) => fileSize(join(file.parentPath, file.name))));
  return { count: files.length, size: sum(sizes) };
}
