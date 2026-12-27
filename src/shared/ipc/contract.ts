import { z } from 'zod';
import {
  type Activity,
  type DocumentDetails,
  documentFilterSchema,
  type DocumentPage,
  type FolderItem,
  type ImportIssue,
  type ImportResult,
} from '../domain/library';
import { type Settings, settingsSchema } from '../domain/settings';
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
const id = z.number().int().positive();
const documentIds = z.object({ documentIds: z.array(id).min(1) }).strict();

/** Every request that the interface can make. The main process rejects anything else. */
export const contract = {
  'app.info': method<{ version: string; platform: string }>()(nothing),
  /** Attempts a connection from each process and reports whether it was refused. */
  'privacy.check': method<{ main: boolean; core: boolean; parser: boolean; ai: boolean }>()(
    nothing,
  ),
  'settings.get': method<Settings>()(nothing),
  'settings.update': method<Settings>()(settingsSchema.partial()),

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
  /** Looks for new and changed files in the original folder. */
  'folders.scan': method<void>()(z.object({ folderId: id }).strict()),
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
  'documents.get': method<DocumentDetails>()(z.object({ documentId: id }).strict()),
  'documents.remove': method<void>()(documentIds),
  /** Reads the documents again from the stored copy. */
  'documents.reprocess': method<void>()(documentIds),
};

/** Messages that the application sends to the interface without a request. */
export interface AppEvents {
  /** Documents, folders or background work changed. Sent at most a few times each second. */
  'library.changed': Record<string, never>;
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
