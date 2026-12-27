import { and, desc, eq, isNull } from 'drizzle-orm';
import { realpath, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import type { DocumentType } from '../../shared/domain/documents';
import type { ImportResult } from '../../shared/domain/library';
import { AppError, type ErrorCode } from '../../shared/errors';
import type { Database } from '../db/database';
import type { ContentStore } from '../db/content-store';
import { blobs, documents, documentVersions, importIssues } from '../db/schema';
import type { Job, JobContext, JobHandler, JobQueue } from '../jobs/queue';
import { checkFile, toFileError, typeFromName } from './file-check';
import { findSameContent } from './library';

export interface FoundFile {
  path: string;
  type: DocumentType;
  size: number;
  modifiedAt: number;
}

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

  /** Notes a file and queues it. Returns false if the library already has it unchanged. */
  addFile(file: FoundFile, folderId: number | null): boolean {
    const { path, type, size, modifiedAt } = file;
    const existing = this.#db.select().from(documents).where(eq(documents.sourcePath, path)).get();
    const values = {
      sourceSize: size,
      sourceModifiedAt: modifiedAt,
      sourceMissing: false,
      ...(folderId === null ? {} : { folderId }),
    };
    if (!existing) {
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
      existing.status !== 'failed' &&
      existing.status !== 'cancelled';
    this.#db.update(documents).set(values).where(eq(documents.id, existing.id)).run();
    if (!isUnchanged) this.#queueImport(existing.id);
    return !isUnchanged;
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

    let stored: Awaited<ReturnType<ContentStore['add']>>;
    try {
      await checkFile(sourcePath, type);
      stored = await this.#store.add(sourcePath, signal);
    } catch (error) {
      const reason = toFileError(error);
      if (!(reason instanceof AppError) || reason.code === 'DISK_FULL') throw reason;
      this.report(sourcePath, reason.code);
      if (!latest) this.#db.delete(documents).where(eq(documents.id, id)).run();
      return;
    }
    signal.throwIfAborted();
    this.#db.delete(importIssues).where(eq(importIssues.sourcePath, sourcePath)).run();
    if (latest?.blobHash === stored.hash) {
      if (document.status === 'failed' || document.status === 'cancelled') {
        await this.reprocess([id]);
      }
      return;
    }

    this.#db.transaction((tx) => {
      // Keep a record of every stored file, so that unused ones are found and deleted.
      tx.insert(blobs).values(stored).onConflictDoNothing().run();

      const sameContent = latest ? undefined : findSameContent(this.#db, stored.hash, id);
      if (sameContent !== undefined) {
        this.report(sourcePath, 'DUPLICATE', sameContent);
        tx.delete(documents).where(eq(documents.id, id)).run();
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
