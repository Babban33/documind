import { z } from 'zod';
import { type Settings, settingsSchema } from '../domain/settings';
import type { ErrorDetails } from '../errors';

interface MethodDefinition<Input extends z.ZodTypeAny, Output> {
  input: Input;
  /** Exists only for type inference. */
  output?: Output;
}

const method =
  <Output>() =>
  <Input extends z.ZodTypeAny>(input: Input): MethodDefinition<Input, Output> => ({ input });

const nothing = z.object({}).strict();

/** Every request that the interface can make. The main process rejects anything else. */
export const contract = {
  'app.info': method<{ version: string; platform: string }>()(nothing),
  /** Attempts a connection from each process and reports whether it was refused. */
  'privacy.check': method<{ main: boolean; core: boolean; parser: boolean; ai: boolean }>()(
    nothing,
  ),
  'settings.get': method<Settings>()(nothing),
  'settings.update': method<Settings>()(settingsSchema.partial()),
};

/** Messages that the application sends to the interface without a request. */
export interface AppEvents {
  'app.ready': Record<string, never>;
}

export type Method = keyof typeof contract;
export type Input<M extends Method> = z.input<(typeof contract)[M]['input']>;
export type ParsedInput<M extends Method> = z.output<(typeof contract)[M]['input']>;
export type Output<M extends Method> = NonNullable<(typeof contract)[M]['output']>;
export type EventName = keyof AppEvents;

export type Result<Value> = { ok: true; value: Value } | { ok: false; error: ErrorDetails };

export function isMethod(value: unknown): value is Method {
  return typeof value === 'string' && Object.hasOwn(contract, value);
}
