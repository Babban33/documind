import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  notInArray,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { basename, dirname } from 'node:path';
import type { DocumentStatus } from '../../shared/domain/documents';
import type {
  Activity,
  DocumentDetails,
  DocumentFilter,
  DocumentItem,
  DocumentPage,
  FolderItem,
  ImportIssue,
} from '../../shared/domain/library';
import { AppError, describeError, isErrorCode } from '../../shared/errors';
import type { Database } from '../db/database';
import type { ContentStore } from '../db/content-store';
import {
  blobs,
  dataTables,
  documents,
  documentVersions,
  folders,
  importIssues,
  jobs,
  skippedFiles,
} from '../db/schema';

const endedEarly: DocumentStatus[] = ['failed', 'cancelled'];
const issuesToShow = 500;

/** A folder and everything inside it. */
export const folderWithDescendants = (folderId: number) => sql`(
  WITH RECURSIVE inside(id) AS (
    SELECT ${folderId}
    UNION SELECT folders.id FROM folders JOIN inside ON folders.parent_id = inside.id
  ) SELECT id FROM inside)`;

/** A condition on the `documents` table. */
export function matchesFilter(filter: DocumentFilter): SQL | undefined {
  const { folderId, name, types, status, modifiedFrom, modifiedTo, documentIds } = filter;
  return and(
    folderId === undefined
      ? undefined
      : sql`${documents.folderId} IN ${folderWithDescendants(folderId)}`,
    name ? sql`instr(lower(${documents.name}), lower(${name})) > 0` : undefined,
    types?.length ? inArray(documents.type, types) : undefined,
    status === 'ready' ? eq(documents.status, 'ready') : undefined,
    status === 'missing' ? eq(documents.sourceMissing, true) : undefined,
    status === 'failed' ? inArray(documents.status, endedEarly) : undefined,
    status === 'processing' ? notInArray(documents.status, ['ready', ...endedEarly]) : undefined,
    modifiedFrom === undefined ? undefined : gte(documents.sourceModifiedAt, modifiedFrom),
    modifiedTo === undefined ? undefined : lte(documents.sourceModifiedAt, modifiedTo),
    // One parameter, because the list can be longer than the number of parameters that are allowed.
    documentIds
      ? sql`${documents.id} IN (SELECT value FROM json_each(${JSON.stringify(documentIds)}))`
      : undefined,
  );
}

/** Reads the library and removes things from it. */
export class Library {
  readonly #db: Database;
  readonly #store: ContentStore;

  constructor(db: Database, store: ContentStore) {
    this.#db = db;
    this.#store = store;
  }

  /** All folders, each with the number of documents in it and in the folders inside it. */
  folders(): FolderItem[] {
    const counts = this.#db
      .select({
        folderId: documents.folderId,
        total: count(),
        failed: sql<number>`sum(${documents.status} IN ('failed', 'cancelled'))`,
        ready: sql<number>`sum(${documents.status} = 'ready')`,
      })
      .from(documents)
      .groupBy(documents.folderId)
      .all();
    const items = new Map(
      this.#folders().map((folder) => [folder.id, { ...folder, total: 0, failed: 0, ready: 0 }]),
    );
    for (const { folderId, total, failed, ready } of counts) {
      let folder = folderId === null ? undefined : items.get(folderId);
      while (folder) {
        folder.total += total;
        folder.failed += failed;
        folder.ready += ready;
        folder = folder.parentId === null ? undefined : items.get(folder.parentId);
      }
    }
    return [...items.values()];
  }

  #folders() {
    return this.#db
      .select({
        id: folders.id,
        parentId: folders.parentId,
        name: folders.name,
        watched: folders.watched,
      })
      .from(folders)
      .orderBy(sql`${folders.name} COLLATE NOCASE`)
      .all();
  }

  sourcePathOf(folderId: number): string {
    const folder = this.#db.select().from(folders).where(eq(folders.id, folderId)).get();
    if (!folder) throw new AppError('NOT_FOUND');
    return folder.sourcePath;
  }

  setWatched(folderId: number, watched: boolean): void {
    this.#db.update(folders).set({ watched }).where(eq(folders.id, folderId)).run();
  }

  /** The folders on this computer that are watched for changes. */
  watchedPaths(): string[] {
    return this.#db
      .select({ path: folders.sourcePath })
      .from(folders)
      .where(eq(folders.watched, true))
      .all()
      .map(({ path }) => path);
  }

  /** Maps each folder to its full path. */
  folderPaths(): Map<number, string> {
    const items = new Map(this.#folders().map((folder) => [folder.id, folder]));
    const paths = new Map<number, string>();
    type Folder = Pick<FolderItem, 'id' | 'parentId' | 'name'>;
    const pathOf = ({ id, parentId, name }: Folder): string => {
      const known = paths.get(id);
      if (known !== undefined) return known;
      const parent = parentId === null ? undefined : items.get(parentId);
      const path = parent ? `${pathOf(parent)}/${name}` : name;
      paths.set(id, path);
      return path;
    };
    for (const folder of items.values()) pathOf(folder);
    return paths;
  }

  documents(filter: DocumentFilter, offset: number, limit: number): DocumentPage {
    const where = matchesFilter(filter);
    const total =
      this.#db.select({ total: count() }).from(documents).where(where).get()?.total ?? 0;
    const rows = this.#selectDocuments()
      .where(where)
      .orderBy(sql`${documents.name} COLLATE NOCASE`, documents.id)
      .limit(limit)
      .offset(offset)
      .all();
    const paths = this.folderPaths();
    return { total, items: rows.map((row) => toItem(row, paths)) };
  }

  documentIds(filter: DocumentFilter): number[] {
    return this.#db
      .select({ id: documents.id })
      .from(documents)
      .where(matchesFilter(filter))
      .all()
      .map(({ id }) => id);
  }

  document(documentId: number): DocumentDetails {
    const row = this.#selectDocuments().where(eq(documents.id, documentId)).get();
    if (!row) throw new AppError('NOT_FOUND');
    const version = this.#db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.documentId, documentId))
      .orderBy(desc(documentVersions.number))
      .get();
    return {
      ...toItem(row, this.folderPaths()),
      sourcePath: row.document.sourcePath,
      unitCount: version?.unitCount ?? null,
      characterCount: version?.characterCount ?? null,
      ocrConfidence: version?.ocrConfidence ?? null,
      tableCount: version
        ? (this.#db
            .select({ total: count() })
            .from(dataTables)
            .where(eq(dataTables.versionId, version.id))
            .get()?.total ?? 0)
        : 0,
    };
  }

  #selectDocuments() {
    return this.#db
      .select({
        document: documents,
        versionNumber: sql<number>`coalesce((
          SELECT max(number) FROM document_versions
          WHERE document_versions.document_id = documents.id), 0)`,
      })
      .from(documents)
      .$dynamic();
  }

  /** Deletes documents with their text, search data and versions. */
  remove(documentIds: number[]): void {
    this.#db.transaction((tx) => {
      const chosen = tx
        .select({ sourcePath: documents.sourcePath })
        .from(documents)
        // Only folders are searched for new files.
        .where(and(inArray(documents.id, documentIds), isNotNull(documents.folderId)))
        .all();
      for (const { sourcePath } of chosen) keepRemoved(tx, sourcePath);
      tx.delete(documents).where(inArray(documents.id, documentIds)).run();
    });
  }

  removeFolder(folderId: number): void {
    this.#db.transaction((tx) => {
      const folder = tx.select().from(folders).where(eq(folders.id, folderId)).get();
      if (folder && folder.parentId !== null) keepRemoved(tx, folder.sourcePath);
      tx.delete(folders).where(eq(folders.id, folderId)).run();
    });
  }

  /** Deletes stored originals that no version uses. Must not run while a file is being added. */
  async removeUnusedContent(): Promise<void> {
    const unused = this.#db
      .select({ hash: blobs.hash })
      .from(blobs)
      .leftJoin(documentVersions, eq(documentVersions.blobHash, blobs.hash))
      .where(isNull(documentVersions.id))
      .all();
    for (const { hash } of unused) {
      await this.#store.remove(hash);
      this.#db.delete(blobs).where(eq(blobs.hash, hash)).run();
    }
  }

  issues(): ImportIssue[] {
    return this.#db
      .select()
      .from(importIssues)
      .orderBy(desc(importIssues.id))
      .limit(issuesToShow)
      .all()
      .map(({ id, sourcePath, code, relatedName }) => ({
        id,
        name: basename(sourcePath),
        location: dirname(sourcePath),
        error: describeError(isErrorCode(code) ? code : 'INTERNAL'),
        relatedName,
      }));
  }

  clearIssues(): void {
    this.#db.delete(importIssues).run();
  }

  activity(): Activity {
    const running = this.#db
      .select({
        id: jobs.id,
        kind: jobs.kind,
        progress: jobs.progress,
        name: documents.name,
        payload: jobs.payload,
      })
      .from(jobs)
      .leftJoin(documents, eq(documents.id, jobs.documentId))
      .where(eq(jobs.status, 'running'))
      .orderBy(jobs.id)
      .all()
      .map(({ id, kind, progress, name, payload }) => {
        const { path, name: title } = payload;
        const described = typeof title === 'string' ? title : '';
        return {
          id,
          kind,
          progress,
          name: name ?? (typeof path === 'string' ? basename(path) : described),
        };
      });
    const [waiting] = this.#db
      .select({ total: count() })
      .from(jobs)
      .where(eq(jobs.status, 'queued'))
      .all();
    const [issues] = this.#db.select({ total: count() }).from(importIssues).all();
    return { running, waiting: waiting?.total ?? 0, issues: issues?.total ?? 0 };
  }
}

/** Looking for changes must not bring back what the user removed. */
function keepRemoved(db: Pick<Database, 'insert'>, sourcePath: string): void {
  db.insert(skippedFiles)
    .values({ sourcePath, removed: true })
    .onConflictDoUpdate({ target: skippedFiles.sourcePath, set: { removed: true } })
    .run();
}

function toItem(
  { document, versionNumber }: { document: typeof documents.$inferSelect; versionNumber: number },
  folderPaths: Map<number, string>,
): DocumentItem {
  const { folderId, errorCode } = document;
  return {
    id: document.id,
    name: document.name,
    type: document.type,
    folderId,
    folderPath: folderId === null ? '' : (folderPaths.get(folderId) ?? ''),
    status: document.status,
    error: isErrorCode(errorCode) ? describeError(errorCode) : null,
    size: document.sourceSize,
    modifiedAt: document.sourceModifiedAt,
    addedAt: document.createdAt.getTime(),
    versionNumber,
    sourceMissing: document.sourceMissing,
  };
}

/** Documents that hold this content now, other than the given one. */
export function findSameContent(db: Database, hash: string, exceptId: number) {
  const { id, name, type, sourcePath, folderId } = documents;
  return db
    .select({ id, name, type, sourcePath, folderId })
    .from(documentVersions)
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .where(
      and(
        eq(documentVersions.blobHash, hash),
        sql`${documents.id} <> ${exceptId}`,
        or(eq(documents.currentVersionId, documentVersions.id), isNull(documents.currentVersionId)),
      ),
    )
    .get();
}
