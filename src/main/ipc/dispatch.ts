import { AppError, describeError } from '@shared/errors';
import { contract, isMethod, type Method, type Result } from '@shared/ipc/contract';

export type Handle = (method: Method, input: unknown) => unknown;

/** Runs an action and converts failures to plain data. */
export async function answer(
  action: () => unknown,
  reportFailure: (error: unknown) => void,
): Promise<Result<unknown>> {
  try {
    return { ok: true, value: await action() };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, error: describeError(error.code) };
    reportFailure(error);
    return { ok: false, error: describeError('INTERNAL') };
  }
}

/** Validates a request from the interface and runs it. */
export async function dispatch(
  handle: Handle,
  method: unknown,
  input: unknown,
  reportFailure: (method: string, error: unknown) => void,
): Promise<Result<unknown>> {
  if (!isMethod(method)) return { ok: false, error: describeError('INVALID_REQUEST') };

  const parsed = contract[method].input.safeParse(input);
  if (!parsed.success) return { ok: false, error: describeError('INVALID_REQUEST') };

  return answer(
    () => handle(method, parsed.data),
    (error) => reportFailure(method, error),
  );
}
