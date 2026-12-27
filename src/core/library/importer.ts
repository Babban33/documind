import { and, desc, eq, isNull } from 'drizzle-orm';
import { realpath, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import type { DocumentType } from '../../shared/domain/documents';
import type { ImportResult } from '../../shared/domain/library';
import { AppError, type ErrorCode } from '../../shared/errors';
import type { Database } from '../db/database';
import type { ContentStore } from '../db/content-store';
import { blobs, documents, documentVersions, importIssues, skippedFiles } from '../db/schema';
import type { Job, JobContext, JobHandler, JobQueue } from '../jobs/queue';
import { checkFile, toFileError, typeFromName } from './file-check';
import { findSameContent } from './library';
import { removeLostFolder, wasRenamed } from './missing-files';

export interface FoundFile {
  path: string;
  type: DocumentType;
  size: number;
  modifiedAt: number;
}

/** Shows cheaply whether a file changed. */
type FileState = Pick<FoundFile, 'size' | 'modifiedAt'>;

const copyAttempts = 3;

interface ImporterOptions {
  db: Database;
  store: ContentStore;
  queue: () => JobQueue;
}

/** Brings files into the library: notes each file, checks it and stores a copy. */
export class Importer {
  readonly #db: Database;
  readonly #store: ContentStore;
  readonly #queue: () => JobQueue;

  constructor({ db, store, queue }: ImporterOptions) {
    this.#db = db;
    this.#store = store;
    this.#queue = queue;
  }

  /** Accepts paths that the user chose. Problems with one file do not affect the others. */
  async importPaths(paths: string[]): Promise<ImportResult> {
    const result: ImportResult = { added: 0, folders: 0, rejected: 0 };
    for (const chosen of paths) {
      try {
        const path = await realpath(chosen);
        const details = await stat(path);
        if (details.isDirectory()) {
          this.#queue().add({ kind: 'scan', key: `scan:${path}`, payload: { path }, priority: 1 });
          result.folders += 1;
          continue;
        }
        const type = typeFromName(path);
        if (!type) throw new AppError('UNSUPPORTED_TYPE');
        const { size, mtimeMs } = details;
        if (!this.addFile({ path, type, size, modifiedAt: mtimeMs }, null)) {
          throw new AppError('ALREADY_IMPORTED');
        }
        result.added += 1;
      } catch (error) {
        const reason = toFileError(error);
        if (!(reason instanceof AppError)) throw reason;
        this.report(chosen, reason.code);
        result.rejected += 1;
      }
    }
    return result;
  }

  /**
   * Notes a file and queues it. Returns false if the library already has it unchanged.
   * Looking for changes also leaves out files that failed before or that the user removed.
   */
  addFile(file: FoundFile, folderId: number | null, { onlyChanges = false } = {}): boolean {
    const { path, type, size, modifiedAt } = file;
    const existing = this.#db.select().from(documents).where(eq(documents.sourcePath, path)).get();
    const values = {
      sourceSize: size,
      sourceModifiedAt: modifiedAt,
      sourceMissing: false,
      ...(folderId === null ? {} : { folderId }),
    };
    if (!existing) {
      if (onlyChanges && this.#isSkipped(file)) return false;
      this.#db.delete(skippedFiles).where(eq(skippedFiles.sourcePath, path)).run();
      const { id } = this.#db
        .insert(documents)
        .values({ ...values, name: basename(path), type, sourcePath: path, status: 'selected' })
        .returning({ id: documents.id })
        .get();
      this.#queueImport(id);
      return true;
    }
    const isUnchanged =
      existing.sourceSize === size &&
      existing.sourceModifiedAt === modifiedAt &&
      (onlyChanges || (existing.status !== 'failed' && existing.status !== 'cancelled'));
    const isNoted =
      isUnchanged &&
      !existing.sourceMissing &&
      (folderId === null || existing.folderId === folderId);
    if (!isNoted) {
      this.#db.update(documents).set(values).where(eq(documents.id, existing.id)).run();
    }
    if (!isUnchanged) this.#queueImport(existing.id);
    return !isUnchanged;
  }

  #isSkipped({ path, size, modifiedAt }: FoundFile): boolean {
    const skipped = this.#db
      .select()
      .from(skippedFiles)
      .where(eq(skippedFiles.sourcePath, path))
      .get();
    if (!skipped) return false;
    return skipped.removed || (skipped.size === size && skipped.modifiedAt === modifiedAt);
  }

  /** Processes documents again from the start, using the stored copy when there is one. */
  async reprocess(documentIds: number[]): Promise<void> {
    // Results of the earlier work must not arrive after the new ones.
    await this.#queue().cancel({ documentIds, kinds: ['extract', 'recognise', 'chunk', 'embed'] });
    this.#db.transaction((tx) => {
      for (const id of documentIds) {
        const version = this.#latestVersion(id);
        const { changes } = tx
          .update(documents)
          .set({ status: version ? 'imported' : 'selected', errorCode: null })
          .where(eq(documents.id, id))
          .run();
        if (changes === 0) continue;
        if (version) this.#queueExtraction(id, version.id);
        else this.#queueImport(id);
      }
    });
  }

  report(path: string, code: ErrorCode, relatedName: string | null = null): void {
    const values = { code, relatedName, createdAt: new Date() };
    this.#db
      .insert(importIssues)
      .values({ sourcePath: path, ...values })
      .onConflictDoUpdate({ target: importIssues.sourcePath, set: values })
      .run();
  }

  /** Checks one file and stores a copy of it. */
  readonly importJob: JobHandler = {
    lane: 'files',
    run: (job, context) => this.#import(job, context),
    onEnd: (job, status, code) => {
      if (job.documentId === null) return;
      this.#db
        .update(documents)
        .set({ status, errorCode: code ?? null })
        // A document that already has text stays usable when its new version cannot be read.
        .where(and(eq(documents.id, job.documentId), isNull(documents.currentVersionId)))
        .run();
    },
  };

  async #import(job: Job, { signal }: JobContext): Promise<void> {
    const document = this.#db
      .select()
      .from(documents)
      .where(eq(documents.id, job.documentId ?? 0))
      .get();
    if (!document) return;
    const { id, sourcePath, type } = document;
    const latest = this.#latestVersion(id);
    const state = { size: document.sourceSize, modifiedAt: document.sourceModifiedAt };

    let stored: Awaited<ReturnType<ContentStore['add']>>;
    try {
      stored = await this.#copy(sourcePath, type, state, signal);
    } catch (error) {
      const reason = toFileError(error);
      if (!(reason instanceof AppError) || reason.code === 'DISK_FULL') throw reason;
      this.report(sourcePath, reason.code);
      // Another program can have locked the file for a moment, so it is tried again next time.
      const isTemporary = reason.code === 'FILE_UNREADABLE';
      if (latest) {
        if (isTemporary) this.#noteState(id, { ...state, modifiedAt: 0 });
      } else {
        this.#db.delete(documents).where(eq(documents.id, id)).run();
        if (!isTemporary) this.#skip(sourcePath, state);
      }
      return;
    }
    signal.throwIfAborted();
    this.#noteState(id, state);
    this.#db.delete(importIssues).where(eq(importIssues.sourcePath, sourcePath)).run();
    if (latest?.blobHash === stored.hash) {
      if (document.status === 'failed' || document.status === 'cancelled') {
        await this.reprocess([id]);
      }
      return;
    }

    const sameContent = latest ? undefined : findSameContent(this.#db, stored.hash, id);
    const wasMoved =
      sameContent?.type === type && (await wasRenamed(sameContent.sourcePath)) && !signal.aborted;

    this.#db.transaction((tx) => {
      // Keep a record of every stored file, so that unused ones are found and deleted.
      tx.insert(blobs).values(stored).onConflictDoNothing().run();

      if (sameContent) {
        tx.delete(documents).where(eq(documents.id, id)).run();
        if (wasMoved) {
          // The document keeps its versions, search data and citations.
          const { name, folderId, sourceSize, sourceModifiedAt } = document;
          tx.update(documents)
            .set({
              name,
              folderId,
              sourcePath,
              sourceSize,
              sourceModifiedAt,
              sourceMissing: false,
              updatedAt: new Date(),
            })
            .where(eq(documents.id, sameContent.id))
            .run();
        } else {
          this.report(sourcePath, 'DUPLICATE', sameContent.name);
          this.#skip(sourcePath, state, sameContent.id);
        }
        return;
      }
      const version = tx
        .insert(documentVersions)
        .values({ documentId: id, number: (latest?.number ?? 0) + 1, blobHash: stored.hash })
        .returning({ id: documentVersions.id })
        .get();
      tx.update(documents)
        .set({ status: 'imported', errorCode: null, updatedAt: new Date() })
        .where(eq(documents.id, id))
        .run();
      this.#queueExtraction(id, version.id);
    });
    if (wasMoved) await removeLostFolder(this.#db, sameContent.folderId);
  }

  /**
   * Checks and copies a file. Afterwards, `state` describes the file that was copied, because a
   * program can write to it at the same time.
   */
  async #copy(path: string, type: DocumentType, state: FileState, signal: AbortSignal) {
    for (let attempt = 1; ; attempt += 1) {
      const before = await stat(path);
      state.size = before.size;
      state.modifiedAt = before.mtimeMs;
      await checkFile(path, type);
      const stored = await this.#store.add(path, signal);
      const after = await stat(path);
      const isSame = after.size === before.size && after.mtimeMs === before.mtimeMs;
      if (isSame || attempt === copyAttempts) return stored;
    }
  }

  #noteState(documentId: number, { size, modifiedAt }: FileState): void {
    this.#db
      .update(documents)
      .set({ sourceSize: size, sourceModifiedAt: modifiedAt })
      .where(eq(documents.id, documentId))
      .run();
  }

  /** Remembers a file that cannot be used, so that it is not read again until it changes. */
  #skip(sourcePath: string, { size, modifiedAt }: FileState, sameAs: number | null = null): void {
    const values = { size, modifiedAt, sameAs, removed: false };
    this.#db
      .insert(skippedFiles)
      .values({ sourcePath, ...values })
      .onConflictDoUpdate({ target: skippedFiles.sourcePath, set: values })
      .run();
  }

  #latestVersion(documentId: number) {
    return this.#db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.documentId, documentId))
      .orderBy(desc(documentVersions.number))
      .get();
  }

  #queueImport(documentId: number): void {
    this.#queue().add({ kind: 'import', key: `import:${documentId}`, documentId });
  }

  #queueExtraction(documentId: number, versionId: number): void {
    this.#queue().add({
      kind: 'extract',
      key: `extract:${versionId}`,
      documentId,
      payload: { versionId },
    });
  }
}
