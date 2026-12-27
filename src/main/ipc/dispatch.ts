import { AppError, describeError } from '@shared/errors';
import { contract, isMethod, type Method, type Result } from '@shared/ipc/contract';

export type Handle = (method: Method, input: unknown) => unknown;

/** Validates a request from the interface, runs it and converts failures to plain data. */
export async function dispatch(
  handle: Handle,
  method: unknown,
  input: unknown,
  reportFailure: (method: string, error: unknown) => void,
): Promise<Result<unknown>> {
  if (!isMethod(method)) return { ok: false, error: describeError('INVALID_REQUEST') };

  const parsed = contract[method].input.safeParse(input);
  if (!parsed.success) return { ok: false, error: describeError('INVALID_REQUEST') };

  try {
    return { ok: true, value: await handle(method, parsed.data) };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: describeError(error.code) };
    reportFailure(method, error);
    return { ok: false, error: describeError('INTERNAL') };
  }
}
