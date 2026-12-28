import { randomUUID } from 'node:crypto';
import { chmod, copyFile, mkdir, rm } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { and, asc, count, desc, eq, sql } from 'drizzle-orm';
import type { ParserService } from '../../node-shared/services';
import type { SourceLocation } from '../../shared/domain/location';
import type {
  OpenedDocument,
  ViewedCells,
  ViewedPage,
  ViewedSegment,
} from '../../shared/domain/viewer';
import {
  type DocumentType,
  supportedExtensions,
  typesByExtension,
} from '../../shared/domain/documents';
import { AppError } from '../../shared/errors';
import type { ContentStore } from '../db/content-store';
import type { Database } from '../db/database';
import { documents, documentVersions, segments } from '../db/schema';
import { typeFromName } from './file-check';
import type { Library } from './library';

export interface VersionInput {
  documentId: number;
  versionNumber: number;
}

type ViewerMethod = 'drawPage' | 'readCells';

export interface ViewerOptions {
  db: Database;
  store: ContentStore;
  library: Library;
  /** Holds the temporary copies for other applications. */
  copiesFolder: string;
  parser: {
    call: <M extends ViewerMethod>(
      method: M,
      input: ParserService[M]['input'],
    ) => Promise<ParserService[M]['output']>;
    stop: () => Promise<void>;
  };
  timeLimitMs?: number;
  /** After this time without use, the process stops and gives back its memory. */
  idleLimitMs?: number;
}

/** Shows stored versions of documents. Nothing here can change them. */
export class DocumentViewer {
  readonly #options: ViewerOptions;
  #idleTimer: NodeJS.Timeout | undefined;

  constructor(options: ViewerOptions) {
    this.#options = options;
  }

  /** Removes the copies that other applications opened before. */
  async prepare(): Promise<void> {
    const { copiesFolder } = this.#options;
    // Another application can still have a copy open. It is removed at a later start.
    await rm(copiesFolder, { recursive: true, force: true }).catch(() => undefined);
    await mkdir(copiesFolder, { recursive: true });
  }

  open(documentId: number, versionNumber?: number, target?: SourceLocation): OpenedDocument {
    const { db, library } = this.#options;
    const document = library.document(documentId);
    const found = db
      .select({
        version: documentVersions,
        updatedAt: documents.updatedAt,
      })
      .from(documentVersions)
      .innerJoin(documents, eq(documents.id, documentVersions.documentId))
      .where(
        and(
          eq(documentVersions.documentId, documentId),
          versionNumber === undefined ? undefined : eq(documentVersions.number, versionNumber),
        ),
      )
      // Without a number, show the version that search uses.
      .orderBy(
        desc(sql`${documents.currentVersionId} IS ${documentVersions.id}`),
        desc(documentVersions.number),
      )
      .get();
    if (!found) throw new AppError('NOT_FOUND');
    const { version, updatedAt } = found;
    const [total] = db
      .select({ value: count() })
      .from(segments)
      .where(eq(segments.versionId, version.id))
      .all();
    return {
      document,
      versionNumber: version.number,
      isOutdated: version.number < document.versionNumber,
      revision: `${version.id}-${updatedAt.getTime()}`,
      segmentCount: total?.value ?? 0,
      targetSegment: target ? this.#findSegment(version.id, target) : null,
    };
  }

  /** The last segment that starts at or before the location. */
  #findSegment(versionId: number, target: SourceLocation): number | null {
    let start: [field: string, value: number];
    if (target.kind === 'section') start = ['$.paragraph', target.paragraph];
    else if (target.kind === 'lines') start = ['$.start', target.start];
    else return null;
    const segment = this.#options.db
      .select({ ordinal: segments.ordinal })
      .from(segments)
      .where(
        and(
          eq(segments.versionId, versionId),
          sql`json_extract(${segments.location}, ${start[0]}) <= ${start[1]}`,
        ),
      )
      .orderBy(desc(segments.ordinal))
      .limit(1)
      .get();
    return segment?.ordinal ?? null;
  }

  segments(input: VersionInput, offset: number, limit: number): ViewedSegment[] {
    return this.#options.db
      .select({ text: segments.text, location: segments.location })
      .from(segments)
      .where(eq(segments.versionId, this.#version(input).id))
      .orderBy(asc(segments.ordinal))
      .limit(limit)
      .offset(offset)
      .all();
  }

  async page(input: VersionInput, page: number, width: number): Promise<ViewedPage> {
    const { id, path, type } = this.#version(input);
    const drawing = await this.#call('drawPage', { path, type, page, width });
    const segment = this.#options.db
      .select()
      .from(segments)
      .where(
        and(
          eq(segments.versionId, id),
          type === 'pdf' ? sql`json_extract(${segments.location}, '$.page') = ${page}` : undefined,
        ),
      )
      .get();
    return { ...drawing, text: segment?.text ?? '', boxes: segment?.boxes ?? [] };
  }

  async cells(
    input: VersionInput,
    range: { sheet?: string | undefined; firstRow: number; rowCount: number },
  ): Promise<ViewedCells> {
    const { path, type } = this.#version(input);
    return this.#call('readCells', { path, type, sheet: undefined, ...range });
  }

  /** Other applications get a copy, so that they can never change the stored document. */
  async exportCopy(input: VersionInput): Promise<string> {
    const { path, name, type } = this.#version(input);
    const folder = join(this.#options.copiesFolder, randomUUID());
    await mkdir(folder, { recursive: true });
    const copy = join(folder, safeName(name, type));
    await copyFile(path, copy);
    // Shows the user that changes to this copy do not reach the original.
    await chmod(copy, 0o444);
    return copy;
  }

  #version({ documentId, versionNumber }: VersionInput) {
    const version = this.#options.db
      .select({
        id: documentVersions.id,
        hash: documentVersions.blobHash,
        type: documents.type,
        name: documents.name,
      })
      .from(documentVersions)
      .innerJoin(documents, eq(documents.id, documentVersions.documentId))
      .where(
        and(
          eq(documentVersions.documentId, documentId),
          eq(documentVersions.number, versionNumber),
        ),
      )
      .get();
    if (!version) throw new AppError('NOT_FOUND');
    return { ...version, path: this.#options.store.pathOf(version.hash) };
  }

  /** Stops the process if a file keeps it busy for too long. */
  async #call<M extends ViewerMethod>(
    method: M,
    input: ParserService[M]['input'],
  ): Promise<ParserService[M]['output']> {
    const { parser, timeLimitMs = 60_000, idleLimitMs = 300_000 } = this.#options;
    clearTimeout(this.#idleTimer);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      void parser.stop();
    }, timeLimitMs);
    try {
      return await parser.call(method, input);
    } catch (error) {
      if (timedOut) throw new AppError('TIMED_OUT');
      throw error;
    } finally {
      clearTimeout(timer);
      clearTimeout(this.#idleTimer);
      this.#idleTimer = setTimeout(() => void parser.stop(), idleLimitMs);
      this.#idleTimer.unref();
    }
  }
}

/**
 * The system chooses the application by the end of the name, so it must fit the type that was
 * checked. A name comes from the file system, but also from restored backups.
 */
function safeName(name: string, type: DocumentType): string {
  const last = name.split(/[\\/]/).at(-1) ?? '';
  // Marks that change the direction of text can hide the real end of a name.
  const plain = last.replace(/[\p{Cc}\p{Cf}<>:"|?*]/gu, '').replace(/[. ]+$/, '');
  if (typeFromName(plain) === type && plain !== extname(plain)) return plain;
  const extension = supportedExtensions.find((candidate) => typesByExtension[candidate] === type);
  return `${plain || 'document'}.${extension ?? 'txt'}`;
}
