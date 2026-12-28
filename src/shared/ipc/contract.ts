import { z } from 'zod';
import type { BackupDetails, BackupState } from '../domain/backup';
import {
  type ChatMessage,
  chatScopeSchema,
  type Conversation,
  type ConversationItem,
} from '../domain/chat';
import {
  type CalculatedChart,
  type ChartRequest,
  chartRequestSchema,
} from '../domain/chart-request';
import type { Hardware } from '../domain/hardware';
import {
  type Activity,
  type DocumentDetails,
  documentFilterSchema,
  type DocumentPage,
  type FolderItem,
  type ImportIssue,
  type ImportResult,
} from '../domain/library';
import type { RecognitionLanguage } from '../domain/languages';
import { locationSchema } from '../domain/location';
import type { AddModelsResult, ModelItem, ModelKind } from '../domain/models';
import type { Overview } from '../domain/overview';
import { searchModes, type SearchResponse } from '../domain/search';
import type { StorageUse } from '../domain/storage';
import { type Settings, settingsSchema } from '../domain/settings';
import { summaryScopes, type SummaryState } from '../domain/summaries';
import type { TableItem, TablePage, TableRow, TableSummary, Trend } from '../domain/tables';
import type { OpenedDocument, ViewedCells, ViewedPage, ViewedSegment } from '../domain/viewer';
import {
  type ComparedFacts,
  type ComparisonState,
  type FoundValuesPage,
  mostCompared,
  type NamesState,
  type RelatedDocument,
  type SharedPassage,
  type SharedTextPage,
  type Topics,
  valueKinds,
} from '../domain/insights';
import type { Source } from '../domain/source';
import type { ErrorDetails } from '../errors';

interface MethodDefinition<Input extends z.ZodTypeAny, Output> {
  input: Input;
  /** Exists only for type inference. */
  output?: () => Output;
}

const method =
  <Output>() =>
  <Input extends z.ZodTypeAny>(input: Input): MethodDefinition<Input, Output> => ({ input });

const nothing = z.object({}).strict();
const id = z.number().int().positive().safe();
const version = z.object({ documentId: id, versionNumber: id }).strict();
const conversation = z.object({ conversationId: id }).strict();
const documentIds = z.object({ documentIds: z.array(id).min(1) }).strict();

const table = z.object({ tableId: id }).strict();
const columnIndex = z.number().int().min(0);

const summaryTarget = z
  .object({
    scope: z.enum(summaryScopes),
    /** A document or folder. Zero for the whole library. */
    targetId: z.number().int().min(0),
  })
  .strict();

const compared = z.object({ documentIds: z.array(id).min(2).max(mostCompared) }).strict();
const document = z.object({ documentId: id }).strict();

/** Every request that the interface can make. The main process rejects anything else. */
export const contract = {
  'app.info': method<{ version: string; platform: string }>()(nothing),
  /** Bytes of memory that all processes of the application use now. */
  'app.memory': method<number>()(nothing),
  'overview.get': method<Overview>()(nothing),
  /** Attempts a connection from each process and reports whether it was refused. */
  'privacy.check': method<{ main: boolean; core: boolean; parser: boolean; ai: boolean }>()(
    nothing,
  ),
  'settings.get': method<Settings>()(nothing),
  'settings.update': method<Settings>()(settingsSchema.partial()),
  'hardware.get': method<Hardware>()(nothing),

  'storage.get': method<StorageUse>()(nothing),
  /** Deletes earlier versions of documents that no stored text refers to. */
  'storage.removeUnusedVersions': method<void>()(nothing),
  /** Deletes the copies of the database that were made before updates. */
  'storage.removeUpdateCopies': method<void>()(nothing),
  /** Deletes the library that the last restored backup replaced. */
  'storage.removePrevious': method<void>()(nothing),

  'backup.get': method<BackupState>()(nothing),
  /** Lets the user choose a folder and starts to copy the library to it. */
  'backup.create': method<void>()(nothing),
  'backup.cancel': method<void>()(nothing),
  /** Lets the user choose a backup and describes it. Returns null if they cancel. */
  'restore.choose': method<BackupDetails | null>()(nothing),
  /** Replaces the library with the chosen backup. The window loads again after that. */
  'restore.start': method<void>()(nothing),
  /** Brings back the library that the last restored backup replaced. */
  'restore.goBack': method<void>()(nothing),
  'restore.cancel': method<void>()(nothing),

  /** Lets the user choose files. Returns null if they cancel. The interface never sees paths. */
  'import.chooseFiles': method<ImportResult | null>()(nothing),
  /** Like `import.chooseFiles`, for one folder and everything inside it. */
  'import.chooseFolder': method<ImportResult | null>()(nothing),
  'import.issues': method<ImportIssue[]>()(nothing),
  'import.clearIssues': method<void>()(nothing),

  'activity.get': method<Activity>()(nothing),
  /** Stops all work that is waiting or running. */
  'activity.cancel': method<void>()(nothing),

  'folders.list': method<FolderItem[]>()(nothing),
  /** Looks for new, changed and deleted files. */
  'folders.scan': method<void>()(z.object({ folderId: id }).strict()),
  'folders.watch': method<void>()(z.object({ folderId: id, watched: z.boolean() }).strict()),
  'folders.remove': method<void>()(z.object({ folderId: id }).strict()),

  'documents.list': method<DocumentPage>()(
    z
      .object({
        filter: documentFilterSchema,
        offset: z.number().int().min(0),
        limit: z.number().int().min(1).max(500),
      })
      .strict(),
  ),
  /** Every document that matches, for actions on all of them. */
  'documents.ids': method<number[]>()(z.object({ filter: documentFilterSchema }).strict()),
  'documents.get': method<DocumentDetails>()(document),
  /** Documents with the same text or about the same subject, closest first. */
  'documents.related': method<RelatedDocument[]>()(document),
  'documents.remove': method<void>()(documentIds),
  /** Reads the documents again from the stored copy. */
  'documents.reprocess': method<void>()(documentIds),

  'models.list': method<ModelItem[]>()(nothing),
  /** Whether there is a model of each kind. Unlike the list, this needs no time. */
  'models.available': method<Record<ModelKind, boolean>>()(nothing),
  /** Lets the user choose a model file or a folder with models. Returns null if they cancel. */
  'models.choose': method<AddModelsResult | null>()(
    z
      .object({
        from: z.enum(['file', 'folder']),
        /** Stores a copy, instead of using the file where it is. */
        copy: z.boolean(),
      })
      .strict(),
  ),
  /** Uses a model for everything that needs its kind. */
  'models.setDefault': method<void>()(z.object({ modelId: id }).strict()),
  /** Forgets a model. Deletes the file only if it is a copy that DocuMind made. */
  'models.remove': method<void>()(z.object({ modelId: id }).strict()),

  'languages.list': method<RecognitionLanguage[]>()(nothing),
  /** Lets the user choose a language file. */
  'languages.choose': method<void>()(nothing),
  'languages.remove': method<void>()(z.object({ code: z.string() }).strict()),

  /** Finds passages in the contents of documents. */
  'search.run': method<SearchResponse>()(
    z
      .object({
        query: z.string().trim().min(1).max(1000),
        filter: documentFilterSchema,
        limit: z.number().int().min(1).max(100),
        mode: z.enum(searchModes),
      })
      .strict(),
  ),

  /** The last queries, newest first. */
  'search.history': method<string[]>()(nothing),
  'search.clearHistory': method<void>()(nothing),

  'summary.get': method<SummaryState>()(summaryTarget),
  /** Starts to write a summary, or continues with one that was stopped. */
  'summary.write': method<void>()(summaryTarget),
  'summary.stop': method<void>()(summaryTarget),

  /** Groups of documents about the same subject, in the whole library or in one folder. */
  'topics.get': method<Topics>()(z.object({ folderId: id.optional() }).strict()),
  /** Pairs of documents that share text word for word. */
  'shared.list': method<SharedTextPage>()(
    z
      .object({
        documentId: id.optional(),
        offset: z.number().int().min(0),
        limit: z.number().int().min(1).max(200),
      })
      .strict(),
  ),
  'shared.passages': method<SharedPassage[]>()(z.object({ firstId: id, secondId: id }).strict()),

  /** Names and values that were found in the text of documents. */
  'values.list': method<FoundValuesPage>()(
    z
      .object({
        kind: z.enum(valueKinds).optional(),
        documentId: id.optional(),
        text: z.string().max(200).optional(),
        offset: z.number().int().min(0),
        limit: z.number().int().min(1).max(200),
      })
      .strict(),
  ),
  'values.sources': method<Source[]>()(
    z
      .object({ kind: z.enum(valueKinds), key: z.string().max(1000), documentId: id.optional() })
      .strict(),
  ),
  'names.get': method<NamesState>()(document),
  /** Lets the model look for names of persons, organisations and places in a document. */
  'names.find': method<void>()(document),
  'names.stop': method<void>()(document),

  'comparison.get': method<ComparisonState>()(compared),
  /** What can be compared without a model. */
  'comparison.facts': method<ComparedFacts>()(compared),
  /** Compares the documents. The model chooses the aspects if there are none. */
  'comparison.write': method<void>()(
    compared.extend({ aspects: z.array(z.string().trim().min(1).max(80)).max(12) }),
  ),
  'comparison.stop': method<void>()(compared),

  /** The tables in the current versions of documents. */
  'tables.list': method<TablePage>()(
    z
      .object({
        name: z.string().max(200).optional(),
        documentId: id.optional(),
        offset: z.number().int().min(0),
        limit: z.number().int().min(1).max(200),
      })
      .strict(),
  ),
  'tables.get': method<TableItem>()(table),
  'tables.rows': method<TableRow[]>()(
    table.extend({ offset: z.number().int().min(0), limit: z.number().int().min(1).max(500) }),
  ),
  'tables.summary': method<TableSummary>()(table),
  'tables.trend': method<Trend>()(
    table.extend({
      trend: z.discriminatedUnion('by', [
        z
          .object({
            by: z.literal('rows'),
            column: columnIndex,
            combine: z.enum(['sum', 'average']).optional(),
          })
          .strict(),
        z.object({ by: z.literal('columns'), row: z.number().int().min(0).nullable() }).strict(),
      ]),
    }),
  ),
  /** Allows calculations with a table that was read from the layout of a page. */
  'tables.chart': method<CalculatedChart>()(table.extend({ chart: chartRequestSchema })),
  /** Asks the model which columns of the table a description means. */
  'tables.interpret': method<ChartRequest>()(
    table.extend({ text: z.string().trim().min(1).max(500) }),
  ),
  'tables.confirm': method<void>()(table),
  'tables.remove': method<void>()(table),

  'chat.list': method<ConversationItem[]>()(nothing),
  'chat.get': method<Conversation>()(conversation),
  /** Stores a question and starts to answer it. Starts a new conversation if none is given. */
  'chat.ask': method<{ conversationId: number }>()(
    z
      .object({
        conversationId: id.optional(),
        text: z.string().trim().min(1).max(4000),
        scope: chatScopeSchema,
      })
      .strict(),
  ),
  /** Stops the answer that is being written, and keeps its beginning. */
  'chat.stop': method<void>()(conversation),
  /** Writes the last answer again. */
  'chat.retry': method<void>()(conversation),
  'chat.rename': method<void>()(conversation.extend({ title: z.string().trim().min(1).max(200) })),
  'chat.removeAll': method<void>()(nothing),
  'chat.remove': method<void>()(conversation),

  /** Describes one version of a document, and finds where a location is in its text. */
  'viewer.open': method<OpenedDocument>()(
    z
      .object({ documentId: id, versionNumber: id.optional(), target: locationSchema.optional() })
      .strict(),
  ),
  'viewer.segments': method<ViewedSegment[]>()(
    version.extend({ offset: z.number().int().min(0), limit: z.number().int().min(1).max(200) }),
  ),
  /** Draws a page. The width is in pixels. */
  'viewer.page': method<ViewedPage>()(
    version.extend({ page: id, width: z.number().int().min(100).max(4000) }),
  ),
  'viewer.cells': method<ViewedCells>()(
    version.extend({
      /** The first sheet if this is missing. */
      sheet: z.string().optional(),
      firstRow: z.number().int().min(0),
      rowCount: z.number().int().min(1).max(500),
    }),
  ),
  /** Opens a temporary copy in the default application of the system. */
  'viewer.openExternally': method<void>()(version),
};

/** Messages that the application sends to the interface without a request. */
export interface AppEvents {
  /** Documents, folders or background work changed. Sent at most a few times each second. */
  'library.changed': Record<string, never>;
  /** A conversation was added, changed or removed. */
  'chat.changed': Record<string, never>;
  /** How much of a backup was copied and checked, from 0 to 1. */
  'restore.progress': { value: number };
  /** More of an answer was written. */
  'chat.progress': { conversationId: number; message: ChatMessage };
}

export type Method = keyof typeof contract;
export type Input<M extends Method> = z.input<(typeof contract)[M]['input']>;
export type ParsedInput<M extends Method> = z.output<(typeof contract)[M]['input']>;
export type Output<M extends Method> = ReturnType<NonNullable<(typeof contract)[M]['output']>>;
export type EventName = keyof AppEvents;

export type Result<Value> = { ok: true; value: Value } | { ok: false; error: ErrorDetails };

export function isMethod(value: unknown): value is Method {
  return typeof value === 'string' && Object.hasOwn(contract, value);
}
