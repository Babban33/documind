import { desc, sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  blob,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import {
  type CellValue,
  documentStatuses,
  documentTypes,
  jobStatuses,
  type TableColumn,
} from '../../shared/domain/documents';
import { type AnswerNotes, type ChatScope, messageStatuses } from '../../shared/domain/chat';
import type { ErrorCode } from '../../shared/errors';
import { type StoredComparisonRow, valueKinds } from '../../shared/domain/insights';
import { type ModelFacts, modelKinds } from '../../shared/domain/models';
import type { SourceLocation, TextBox } from '../../shared/domain/location';
import { type StoredCitation, summaryScopes } from '../../shared/domain/summaries';

const id = () => integer('id').primaryKey({ autoIncrement: true });
const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' });
const createdAt = () =>
  timestamp('created_at')
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`);
const json = <T>(name: string) => text(name, { mode: 'json' }).$type<T>();

// Library

export const folders = sqliteTable(
  'folders',
  {
    id: id(),
    parentId: integer('parent_id').references((): AnySQLiteColumn => folders.id, {
      onDelete: 'cascade',
    }),
    name: text('name').notNull(),
    /** The folder on the user's computer that was imported. */
    sourcePath: text('source_path').notNull(),
    /** Whether changes on disk are picked up while the application runs. */
    watched: integer('watched', { mode: 'boolean' }).notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('folders_source_path').on(table.sourcePath),
    index('folders_parent').on(table.parentId),
  ],
);

/** Original files, stored once for each distinct content. */
export const blobs = sqliteTable('blobs', {
  hash: text('hash').primaryKey(),
  size: integer('size').notNull(),
  createdAt: createdAt(),
});

export const documents = sqliteTable(
  'documents',
  {
    id: id(),
    folderId: integer('folder_id').references(() => folders.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    type: text('type', { enum: documentTypes }).notNull(),
    sourcePath: text('source_path').notNull(),
    /** Size and modification time of the source file, used to notice changes cheaply. */
    sourceSize: integer('source_size').notNull(),
    sourceModifiedAt: real('source_modified_at').notNull(),
    /** Set when the source file can no longer be found. */
    sourceMissing: integer('source_missing', { mode: 'boolean' }).notNull().default(false),
    /** The version that search and answers use. */
    currentVersionId: integer('current_version_id').references(
      (): AnySQLiteColumn => documentVersions.id,
      { onDelete: 'set null' },
    ),
    status: text('status', { enum: documentStatuses }).notNull().default('imported'),
    errorCode: text('error_code').$type<ErrorCode>(),
    createdAt: createdAt(),
    updatedAt: createdAtNamed('updated_at'),
  },
  (table) => [
    uniqueIndex('documents_source_path').on(table.sourcePath),
    index('documents_folder').on(table.folderId),
    index('documents_status').on(table.status),
  ],
);

function createdAtNamed(name: string) {
  return timestamp(name)
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`);
}

/** Files that were not added to the library, and why. */
export const importIssues = sqliteTable('import_issues', {
  id: id(),
  sourcePath: text('source_path').notNull().unique(),
  code: text('code').$type<ErrorCode>().notNull(),
  /** Name of the document with the same content, for duplicates. */
  relatedName: text('related_name'),
  createdAt: createdAt(),
});

/** Files and folders that looking for changes must leave alone. Adding them by hand still works. */
export const skippedFiles = sqliteTable(
  'skipped_files',
  {
    sourcePath: text('source_path').primaryKey(),
    /** The state in which the file could not be used. A later state is tried again. */
    size: integer('size'),
    modifiedAt: real('modified_at'),
    /** The document that already has this content. */
    sameAs: integer('same_as').references(() => documents.id, { onDelete: 'set null' }),
    /** The user removed it from the library. */
    removed: integer('removed', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [index('skipped_files_same_as').on(table.sameAs)],
);

export const documentVersions = sqliteTable(
  'document_versions',
  {
    id: id(),
    documentId: integer('document_id')
      .notNull()
      .references((): AnySQLiteColumn => documents.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    blobHash: text('blob_hash')
      .notNull()
      .references(() => blobs.hash),
    /** Pages, sheets or similar units. */
    unitCount: integer('unit_count'),
    characterCount: integer('character_count'),
    /** Whether any text came from OCR, and its average confidence. */
    ocrConfidence: real('ocr_confidence'),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('document_versions_number').on(table.documentId, table.number),
    index('document_versions_blob').on(table.blobHash),
  ],
);

// Content

/** Text of one page, section, sheet block or image. */
export const segments = sqliteTable(
  'segments',
  {
    id: id(),
    versionId: integer('version_id')
      .notNull()
      .references(() => documentVersions.id, { onDelete: 'cascade' }),
    ordinal: integer('ordinal').notNull(),
    text: text('text').notNull(),
    location: json<SourceLocation>('location').notNull(),
    boxes: json<TextBox[]>('boxes'),
    /** Identifies the picture and the languages of recognised text, to use it again. */
    pictureHash: text('picture_hash'),
  },
  (table) => [uniqueIndex('segments_ordinal').on(table.versionId, table.ordinal)],
);

/** The unit of search. The keyword index follows this table through triggers. */
export const chunks = sqliteTable(
  'chunks',
  {
    id: id(),
    versionId: integer('version_id')
      .notNull()
      .references(() => documentVersions.id, { onDelete: 'cascade' }),
    documentId: integer('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    segmentId: integer('segment_id')
      .notNull()
      .references(() => segments.id, { onDelete: 'cascade' }),
    ordinal: integer('ordinal').notNull(),
    /** Character range inside the segment. */
    start: integer('start').notNull(),
    end: integer('end').notNull(),
    text: text('text').notNull(),
    hash: text('hash').notNull(),
    location: json<SourceLocation>('location').notNull(),
  },
  (table) => [
    uniqueIndex('chunks_ordinal').on(table.versionId, table.ordinal),
    index('chunks_document').on(table.documentId),
    index('chunks_segment').on(table.segmentId),
    // Also holds the document, so that vector search can apply filters without reading the text.
    index('chunks_hash').on(table.hash, table.documentId),
  ],
);

export const dataTables = sqliteTable(
  'data_tables',
  {
    id: id(),
    versionId: integer('version_id')
      .notNull()
      .references(() => documentVersions.id, { onDelete: 'cascade' }),
    ordinal: integer('ordinal').notNull(),
    name: text('name').notNull(),
    location: json<SourceLocation>('location').notNull(),
    columns: json<TableColumn[]>('columns').notNull(),
    rowCount: integer('row_count').notNull(),
    /** Tables found by layout analysis must be confirmed by the user before use. */
    confirmed: integer('confirmed', { mode: 'boolean' }).notNull(),
  },
  (table) => [uniqueIndex('data_tables_ordinal').on(table.versionId, table.ordinal)],
);

export const dataRows = sqliteTable(
  'data_rows',
  {
    tableId: integer('table_id')
      .notNull()
      .references(() => dataTables.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    /** Number of the row, paragraph or line in the document, for source links. */
    sourceRow: integer('source_row'),
    /** The text of the row, if the document has no cells. */
    excerpt: text('excerpt'),
    cells: json<CellValue[]>('cells').notNull(),
  },
  (table) => [primaryKey({ columns: [table.tableId, table.position] })],
);

// Local models and vectors

export const models = sqliteTable(
  'models',
  {
    id: id(),
    kind: text('kind', { enum: modelKinds }).notNull(),
    name: text('name').notNull(),
    path: text('path').notNull(),
    /** Managed files were copied into the application folder and may be deleted with the entry. */
    managed: integer('managed', { mode: 'boolean' }).notNull(),
    hash: text('hash').notNull(),
    size: integer('size').notNull(),
    metadata: json<ModelFacts>('metadata').notNull(),
    isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('models_path').on(table.path),
    uniqueIndex('models_default')
      .on(table.kind)
      .where(sql`is_default = 1`),
  ],
);

/** One vector index for each embedding model. Vectors from different models are never mixed. */
export const embeddingIndexes = sqliteTable('embedding_indexes', {
  modelHash: text('model_hash').primaryKey(),
  dimensions: integer('dimensions').notNull(),
  status: text('status', { enum: ['building', 'active', 'retired'] }).notNull(),
  createdAt: createdAt(),
});

/** Vectors by text and model, so that identical text is embedded only once. */
export const embeddings = sqliteTable(
  'embeddings',
  {
    chunkHash: text('chunk_hash').notNull(),
    modelHash: text('model_hash')
      .notNull()
      .references(() => embeddingIndexes.modelHash, { onDelete: 'cascade' }),
    vector: blob('vector', { mode: 'buffer' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.chunkHash, table.modelHash] })],
);

// Background work

export const jobs = sqliteTable(
  'jobs',
  {
    id: id(),
    kind: text('kind').notNull(),
    /** Prevents the same work from being queued twice. */
    key: text('key').notNull(),
    documentId: integer('document_id').references(() => documents.id, { onDelete: 'cascade' }),
    payload: json<Record<string, unknown>>('payload').notNull(),
    priority: integer('priority').notNull().default(0),
    status: text('status', { enum: jobStatuses }).notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    progress: real('progress').notNull().default(0),
    errorCode: text('error_code'),
    createdAt: createdAt(),
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at'),
  },
  (table) => [
    // The order in which the queue takes its next job.
    index('jobs_queue').on(table.status, table.kind, desc(table.priority), table.id),
    index('jobs_document').on(table.documentId),
    uniqueIndex('jobs_active_key')
      .on(table.key)
      .where(sql`status IN ('queued', 'running')`),
  ],
);

// Conversations

export const conversations = sqliteTable('conversations', {
  id: id(),
  title: text('title').notNull(),
  scope: json<ChatScope>('scope').notNull(),
  createdAt: createdAt(),
  updatedAt: createdAtNamed('updated_at'),
});

export const messages = sqliteTable(
  'messages',
  {
    id: id(),
    conversationId: integer('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['user', 'assistant'] }).notNull(),
    content: text('content').notNull(),
    status: text('status', { enum: messageStatuses }).notNull(),
    errorCode: text('error_code').$type<ErrorCode>(),
    /** What a person should know about how the answer was made. */
    notes: json<AnswerNotes>('notes'),
    /** Structured content such as charts and comparisons. */
    attachments: json<unknown[]>('attachments'),
    createdAt: createdAt(),
  },
  (table) => [index('messages_conversation').on(table.conversationId, table.id)],
);

/** Keeps its own copy of the evidence, so that it stays checkable after a document changes. */
export const citations = sqliteTable(
  'citations',
  {
    id: id(),
    messageId: integer('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    number: integer('tag').notNull(),
    documentId: integer('document_id').references(() => documents.id, { onDelete: 'set null' }),
    versionId: integer('version_id').references(() => documentVersions.id, {
      onDelete: 'set null',
    }),
    documentName: text('document_name').notNull(),
    folderPath: text('folder_path').notNull(),
    versionNumber: integer('version_number').notNull(),
    location: json<SourceLocation>('location').notNull(),
    excerpt: text('excerpt').notNull(),
    /** Average certainty of text recognition from 0 to 100, if the passage came from it. */
    confidence: real('confidence'),
  },
  (table) => [
    uniqueIndex('citations_tag').on(table.messageId, table.number),
    index('citations_version').on(table.versionId),
    index('citations_document').on(table.documentId),
  ],
);

// Derived content

export const summaries = sqliteTable(
  'summaries',
  {
    id: id(),
    scope: text('scope', { enum: summaryScopes }).notNull(),
    /** The document or folder. Zero stands for the whole collection. */
    targetId: integer('target_id').notNull(),
    text: text('text').notNull(),
    /** The passages that the text refers to, as they were when it was written. */
    citations: json<StoredCitation[]>('citations').notNull().default([]),
    /** The version that a summary of changes compares with. */
    fromVersion: integer('from_version'),
    /** Whether only a part of each document was read. */
    isSampled: integer('is_sampled', { mode: 'boolean' }).notNull().default(false),
    /** Documents that were read. The others are too many. */
    readCount: integer('read_count').notNull().default(0),
    isCut: integer('is_cut', { mode: 'boolean' }).notNull().default(false),
    modelName: text('model_name').notNull(),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex('summaries_target').on(table.scope, table.targetId)],
);

/** The document versions that a summary used, to tell whether it is out of date. */
export const summarySources = sqliteTable(
  'summary_sources',
  {
    summaryId: integer('summary_id')
      .notNull()
      .references(() => summaries.id, { onDelete: 'cascade' }),
    documentId: integer('document_id').notNull(),
    versionNumber: integer('version_number').notNull(),
  },
  (table) => [primaryKey({ columns: [table.summaryId, table.documentId] })],
);

/** Finished steps of summaries, so that stopped work continues and unchanged parts are kept. */
export const summaryNotes = sqliteTable(
  'summary_notes',
  {
    /** Identifies the scope, the model and everything that the model read. */
    key: text('key').primaryKey(),
    scope: text('scope', { enum: summaryScopes }).notNull(),
    targetId: integer('target_id').notNull(),
    text: text('text').notNull(),
  },
  (table) => [index('summary_notes_target').on(table.scope, table.targetId)],
);

/** What code found out about the text of a document. It is made again for each new text. */
export const documentAnalyses = sqliteTable('document_analyses', {
  documentId: integer('document_id')
    .primaryKey()
    .references(() => documents.id, { onDelete: 'cascade' }),
  versionId: integer('version_id').notNull(),
  createdAt: createdAt(),
  /** The passages in which the model has looked for names so far. */
  namesRead: integer('names_read').notNull().default(0),
  hasNames: integer('has_names', { mode: 'boolean' }).notNull().default(false),
});

/** Numbers that stand for short phrases of a document. Equal texts have equal numbers. */
export const fingerprints = sqliteTable(
  'fingerprints',
  {
    hash: integer('hash').notNull(),
    documentId: integer('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.hash, table.documentId] }),
    index('fingerprints_document').on(table.documentId),
  ],
);

/** The words that a document uses most, without those that every text contains. */
export const documentTerms = sqliteTable(
  'document_terms',
  {
    term: text('term').notNull(),
    documentId: integer('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    count: integer('count').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.term, table.documentId] }),
    index('document_terms_document').on(table.documentId),
  ],
);

/** Documents with text in common. The first one has the smaller number. */
export const sharedTexts = sqliteTable(
  'shared_texts',
  {
    firstId: integer('first_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    secondId: integer('second_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    /** Words of the first document that are also in the second one. */
    words: integer('words').notNull(),
    /** Parts of each document that are in the other one, from 0 to 1. */
    firstShare: real('first_share').notNull(),
    secondShare: real('second_share').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.firstId, table.secondId] }),
    index('shared_texts_second').on(table.secondId),
  ],
);

/** Names and values that were found in the text of the current versions. */
export const entities = sqliteTable(
  'entities',
  {
    id: id(),
    versionId: integer('version_id')
      .notNull()
      .references(() => documentVersions.id, { onDelete: 'cascade' }),
    documentId: integer('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    chunkId: integer('chunk_id')
      .notNull()
      .references(() => chunks.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: valueKinds }).notNull(),
    /** What the document calls the value, for example "Invoice number". */
    label: text('label'),
    /** Exactly as it is in the text. */
    value: text('value').notNull(),
    /** The label and value without differences in case and spaces, to join equal ones. */
    key: text('key').notNull(),
  },
  (table) => [
    index('entities_version').on(table.versionId),
    index('entities_chunk').on(table.chunkId),
    index('entities_document').on(table.documentId, table.kind),
    index('entities_key').on(table.kind, table.key, table.documentId),
  ],
);

/** The last comparison of each set of documents. */
export const comparisons = sqliteTable('comparisons', {
  /** The numbers of the documents in ascending order, such as "3,7". */
  key: text('key').primaryKey(),
  rows: json<StoredComparisonRow[]>('rows').notNull(),
  /** The versions that were read, by the number of the document. */
  versions: json<Record<string, number>>('versions').notNull(),
  /** Statements that were left out, because their source did not confirm them. */
  rejected: integer('rejected').notNull(),
  modelName: text('model_name').notNull(),
  createdAt: createdAt(),
});

export const charts = sqliteTable('charts', {
  id: id(),
  title: text('title').notNull(),
  tableId: integer('table_id')
    .notNull()
    .references(() => dataTables.id, { onDelete: 'cascade' }),
  specification: json<Record<string, unknown>>('specification').notNull(),
  createdAt: createdAt(),
});

// Application

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: json<unknown>('value'),
});

export const searchHistory = sqliteTable('search_history', {
  id: id(),
  query: text('query').notNull(),
  createdAt: createdAt(),
});
