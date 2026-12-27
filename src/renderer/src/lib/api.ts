import type { ErrorDetails } from '@shared/errors';
import type { Bridge } from '@shared/ipc/bridge';
import type { AppEvents, EventName, Input, Method, Output } from '@shared/ipc/contract';

declare global {
  interface Window {
    documind: Bridge;
  }
}

export class RequestError extends Error {
  readonly details: ErrorDetails;

  constructor(details: ErrorDetails) {
    super(details.message);
    this.name = 'RequestError';
    this.details = details;
  }
}

export async function request<M extends Method>(method: M, input: Input<M>): Promise<Output<M>> {
  const result = await window.documind.request(method, input);
  if (!result.ok) throw new RequestError(result.error);
  return result.value as Output<M>;
}

/** Returns a function that stops listening. */
export function onEvent<E extends EventName>(
  name: E,
  listener: (payload: AppEvents[E]) => void,
): () => void {
  return window.documind.onEvent((received, payload) => {
    if (received === name) listener(payload as AppEvents[E]);
  });
}
