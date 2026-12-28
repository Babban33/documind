import { and, asc, eq, inArray, type SQL, sql } from 'drizzle-orm';
import type {
  Comparison,
  FoundValue,
  FoundValuesPage,
  ValueKind,
} from '../../shared/domain/insights';
import type { Source } from '../../shared/domain/source';
import type { Database } from '../db/database';
import { chunks, documents, documentVersions, entities } from '../db/schema';
import type { Library } from '../library/library';

export interface ValueFilter {
  kind?: ValueKind | undefined;
  documentId?: number | undefined;
  /** A part of the value or its label. */
  text?: string | undefined;
}

const mostSources = 100;
const mostRows = 100;

/** Reads the names and values that were found in documents. */
export class FoundValues {
  readonly #db: Database;
  readonly #library: Library;

  constructor(db: Database, library: Library) {
    this.#db = db;
    this.#library = library;
  }

  list(filter: ValueFilter, offset: number, limit: number): FoundValuesPage {
    const where = conditionOf(filter);
    const kinds = this.#db
      .select({
        kind: entities.kind,
        count: sql<number>`count(DISTINCT ${entities.key})`,
      })
      .from(entities)
      .where(conditionOf({ ...filter, kind: undefined }))
      .groupBy(entities.kind)
      .all();
    const items = this.#db.all<FoundValue>(sql`
      SELECT kind, max(label) AS label, max(value) AS value, key,
        count(DISTINCT document_id) AS documentCount, count(*) AS passageCount
      FROM ${entities} ${where ? sql`WHERE ${where}` : sql``}
      GROUP BY kind, key
      ORDER BY documentCount DESC, passageCount DESC, key LIMIT ${limit} OFFSET ${offset}`);
    const total = kinds
      .filter(({ kind }) => filter.kind === undefined || kind === filter.kind)
      .reduce((sum, { count }) => sum + count, 0);
    return { kinds, total, items };
  }

  /** The passages that contain a value. */
  sources(kind: ValueKind, key: string, documentId?: number): Source[] {
    const condition = and(
      eq(entities.kind, kind),
      eq(entities.key, key),
      documentId === undefined ? undefined : eq(entities.documentId, documentId),
    );
    return this.#read(condition, mostSources).map(({ source }) => source);
  }

  /** The values that at least two of these documents call by the same name, side by side. */
  compare(documentIds: number[]): Comparison['rows'] {
    const rows = this.#read(
      and(eq(entities.kind, 'field'), inArray(entities.documentId, documentIds)),
    );
    const byLabel = Map.groupBy(rows, ({ label }) => (label ?? '').toLowerCase());
    return [...byLabel.values()]
      .map((group) => ({
        aspect: group[0]?.label ?? '',
        findings: documentIds.map((documentId) => {
          const own = group.filter((row) => row.source.documentId === documentId);
          const values = [...new Set(own.map(({ value }) => value))];
          return own[0] ? { text: values.slice(0, 5).join('; '), source: own[0].source } : null;
        }),
      }))
      .filter(({ findings }) => findings.filter((finding) => finding !== null).length > 1)
      .slice(0, mostRows);
  }

  #read(condition: SQL | undefined, limit = 5000) {
    const paths = this.#library.folderPaths();
    return this.#db
      .select({
        label: entities.label,
        value: entities.value,
        documentId: documents.id,
        documentName: documents.name,
        folderId: documents.folderId,
        versionNumber: documentVersions.number,
        location: chunks.location,
        text: chunks.text,
      })
      .from(entities)
      .innerJoin(chunks, eq(chunks.id, entities.chunkId))
      .innerJoin(documents, eq(documents.id, entities.documentId))
      .innerJoin(documentVersions, eq(documentVersions.id, entities.versionId))
      .where(condition)
      .orderBy(sql`${documents.name} COLLATE NOCASE`, asc(documents.id), asc(chunks.ordinal))
      .limit(limit)
      .all()
      .map(({ label, value, folderId, text, ...place }) => ({
        label,
        value,
        source: {
          ...place,
          folderPath: paths.get(folderId ?? 0) ?? '',
          excerpt: excerptAround(text, value),
        } satisfies Source,
      }));
  }
}

function conditionOf({ kind, documentId, text }: ValueFilter): SQL | undefined {
  return and(
    kind === undefined ? undefined : eq(entities.kind, kind),
    documentId === undefined ? undefined : eq(entities.documentId, documentId),
    // The key is in lower case.
    text ? sql`instr(${entities.key}, ${text.toLowerCase()}) > 0` : undefined,
  );
}

const contextLength = 80;

/** The line with the value, or the words around it if the line is long. */
function excerptAround(text: string, value: string): string {
  const at = text.indexOf(value);
  if (at < 0) return text;
  const end = at + value.length;
  const lineStart = text.lastIndexOf('\n', at - 1) + 1;
  const nextBreak = text.indexOf('\n', end);
  const lineEnd = nextBreak < 0 ? text.length : nextBreak;
  let from = Math.max(lineStart, at - contextLength);
  let to = Math.min(lineEnd, end + contextLength);
  // Whole words.
  if (from > lineStart) from = Math.min(at, text.indexOf(' ', from) + 1 || at);
  if (to < lineEnd) to = Math.max(end, text.lastIndexOf(' ', to));
  return text.slice(from, to).trim();
}
