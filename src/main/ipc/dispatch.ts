import { AppError, describeError } from '@shared/errors';
import {
  contract,
  isMethod,
  type Method,
  type Output,
  type ParsedInput,
  type Result,
} from '@shared/ipc/contract';

export type Handlers = {
  [M in Method]: (input: ParsedInput<M>) => Output<M> | Promise<Output<M>>;
};

/** Validates a request from the interface, runs its handler and converts failures to plain data. */
export async function dispatch(
  handlers: Handlers,
  method: unknown,
  input: unknown,
  reportFailure: (method: string, error: unknown) => void,
): Promise<Result<unknown>> {
  if (!isMethod(method)) return { ok: false, error: describeError('INVALID_REQUEST') };

  const parsed = contract[method].input.safeParse(input);
  if (!parsed.success) return { ok: false, error: describeError('INVALID_REQUEST') };

  try {
    const handler = handlers[method] as (input: unknown) => unknown;
    return { ok: true, value: await handler(parsed.data) };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: describeError(error.code) };
    reportFailure(method, error);
    return { ok: false, error: describeError('INTERNAL') };
  }
}
