import { AppError, type ErrorCode, isErrorCode } from '../shared/errors';

/** The part of Electron's message port that this module uses. */
export interface RpcPort {
  postMessage(message: unknown): void;
  on(event: 'message', listener: (event: { data: unknown }) => void): unknown;
  on(event: 'close', listener: () => void): unknown;
  start(): void;
  close(): void;
}

export interface CallContext<Event = unknown> {
  /** Aborted when the caller cancels or disconnects. */
  signal: AbortSignal;
  /**
   * Sends an intermediate result to the caller. Wait for the promise before the next large one, so
   * that results do not fill the memory of a caller that is slower than the sender.
   */
  emit: (payload: Event) => Promise<void>;
}

/** How many intermediate results of one call can be on their way. */
const maximumEventsOnTheirWay = 8;

/** Maps each method name to its input and output. */
export type Service = Record<string, { input: unknown; output: unknown; event?: unknown }>;

export type ServiceHandlers<S extends Service> = {
  [M in keyof S]: (
    input: S[M]['input'],
    context: CallContext<S[M]['event']>,
  ) => S[M]['output'] | Promise<S[M]['output']>;
};

interface CallOptions<Event> {
  signal?: AbortSignal | undefined;
  onEvent?: (payload: Event) => void;
}

type Message =
  | { type: 'call'; id: number; method: string; input: unknown }
  | { type: 'cancel'; id: number }
  | { type: 'event'; id: number; payload: unknown }
  | { type: 'received'; id: number }
  | { type: 'result'; id: number; value: unknown }
  | { type: 'error'; id: number; code: ErrorCode; cancelled: boolean };

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  onEvent: ((payload: never) => void) | undefined;
}

interface RunningCall {
  controller: AbortController;
  eventsOnTheirWay: number;
  /** Continues a sender that waits until the caller has handled its events. */
  onReceived?: (() => void) | undefined;
}

export class CancelledError extends Error {
  constructor() {
    super('The operation was cancelled');
    this.name = 'AbortError';
  }
}

export function isCancellation(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/** Two-way requests over a message port, with streaming and cancellation. */
export class RpcPeer<Remote extends Service> {
  readonly #port: RpcPort;
  readonly #handlers: Record<string, (input: never, context: CallContext) => unknown>;
  readonly #reportFailure: (method: string, error: unknown) => void;
  readonly #pending = new Map<number, PendingCall>();
  readonly #running = new Map<number, RunningCall>();
  readonly #closed = Promise.withResolvers<void>();
  #nextId = 1;
  #isClosed = false;

  constructor(
    port: RpcPort,
    handlers: Record<string, (input: never, context: CallContext) => unknown>,
    reportFailure: (method: string, error: unknown) => void,
  ) {
    this.#port = port;
    this.#handlers = handlers;
    this.#reportFailure = reportFailure;
    port.on('message', ({ data }) => this.#receive(data as Message));
    port.on('close', () => this.#disconnect());
    port.start();
  }

  get isClosed(): boolean {
    return this.#isClosed;
  }

  /** Resolves when the other side goes away. */
  get closed(): Promise<void> {
    return this.#closed.promise;
  }

  close(): void {
    this.#port.close();
    this.#disconnect();
  }

  call<M extends keyof Remote & string>(
    method: M,
    input: Remote[M]['input'],
    { signal, onEvent }: CallOptions<Remote[M]['event']> = {},
  ): Promise<Remote[M]['output']> {
    if (signal?.aborted) return Promise.reject(new CancelledError());
    if (this.#isClosed) return Promise.reject(new AppError('UNAVAILABLE'));

    const id = this.#nextId++;
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    this.#pending.set(id, { resolve, reject, onEvent });
    const cancel = () => this.#send({ type: 'cancel', id });
    signal?.addEventListener('abort', cancel, { once: true });
    this.#send({ type: 'call', id, method, input });
    return promise.finally(() => signal?.removeEventListener('abort', cancel));
  }

  #send(message: Message): void {
    if (!this.#isClosed) this.#port.postMessage(message);
  }

  #receive(message: Message): void {
    if (message.type === 'call') {
      void this.#run(message.id, message.method, message.input);
      return;
    }
    if (message.type === 'cancel') {
      this.#running.get(message.id)?.controller.abort(new CancelledError());
      return;
    }
    if (message.type === 'received') {
      const call = this.#running.get(message.id);
      if (!call) return;
      call.eventsOnTheirWay -= 1;
      call.onReceived?.();
      return;
    }
    const pending = this.#pending.get(message.id);
    if (message.type === 'event') {
      try {
        pending?.onEvent?.(message.payload as never);
      } finally {
        this.#send({ type: 'received', id: message.id });
      }
      return;
    }
    this.#pending.delete(message.id);
    if (message.type === 'result') pending?.resolve(message.value);
    else pending?.reject(message.cancelled ? new CancelledError() : new AppError(message.code));
  }

  async #run(id: number, method: string, input: unknown): Promise<void> {
    const controller = new AbortController();
    const call: RunningCall = { controller, eventsOnTheirWay: 0 };
    this.#running.set(id, call);
    try {
      const handler = Object.hasOwn(this.#handlers, method) ? this.#handlers[method] : undefined;
      if (!handler) throw new Error('Unknown method');
      const value = await handler(input as never, {
        signal: controller.signal,
        emit: (payload) => this.#emit(id, call, payload),
      });
      this.#send({ type: 'result', id, value });
    } catch (error) {
      const cancelled = isCancellation(error);
      const known = error instanceof AppError && isErrorCode(error.code);
      if (!cancelled && !known) this.#reportFailure(method, error);
      this.#send({ type: 'error', id, code: known ? error.code : 'INTERNAL', cancelled });
    } finally {
      this.#running.delete(id);
    }
  }

  async #emit(id: number, call: RunningCall, payload: unknown): Promise<void> {
    this.#send({ type: 'event', id, payload });
    call.eventsOnTheirWay += 1;
    while (call.eventsOnTheirWay >= maximumEventsOnTheirWay && !this.#isClosed) {
      await new Promise<void>((resolve) => (call.onReceived = resolve));
    }
  }

  #disconnect(): void {
    if (this.#isClosed) return;
    this.#isClosed = true;
    for (const { reject } of this.#pending.values()) reject(new AppError('UNAVAILABLE'));
    this.#pending.clear();
    for (const { controller, onReceived } of this.#running.values()) {
      controller.abort(new CancelledError());
      onReceived?.();
    }
    this.#closed.resolve();
  }
}
