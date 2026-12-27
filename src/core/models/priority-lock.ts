import { CancelledError, isCancellation } from '../../node-shared/rpc';

/** Work for a person who is waiting goes before work that nobody is looking at. */
export type Priority = 'interactive' | 'background';

interface Waiting {
  priority: Priority;
  start: () => void;
}

/**
 * Runs one task at a time. An interactive task interrupts a background task, which starts again
 * from the beginning afterwards.
 */
export class PriorityLock {
  readonly #waiting: Waiting[] = [];
  #running: { priority: Priority; interrupt: () => void } | undefined;

  async run<Value>(
    priority: Priority,
    task: (signal: AbortSignal) => Promise<Value>,
    signal?: AbortSignal,
  ): Promise<Value> {
    for (;;) {
      await this.#acquire(priority, signal);
      const interruption = new AbortController();
      this.#running = { priority, interrupt: () => interruption.abort(new CancelledError()) };
      // It can have arrived a moment ago.
      if (priority === 'background' && this.#isInteractiveWaiting()) this.#running.interrupt();
      try {
        return await task(
          signal ? AbortSignal.any([signal, interruption.signal]) : interruption.signal,
        );
      } catch (error) {
        const interrupted = interruption.signal.aborted && !signal?.aborted;
        if (!interrupted || !isCancellation(error)) throw error;
      } finally {
        this.#running = undefined;
        this.#startNext();
      }
    }
  }

  #acquire(priority: Priority, signal: AbortSignal | undefined): Promise<void> {
    if (signal?.aborted) return Promise.reject(new CancelledError());
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    const cancel = () => {
      this.#waiting.splice(this.#waiting.indexOf(entry), 1);
      reject(new CancelledError());
    };
    const entry: Waiting = {
      priority,
      start: () => {
        signal?.removeEventListener('abort', cancel);
        resolve();
      },
    };
    signal?.addEventListener('abort', cancel, { once: true });
    this.#waiting.push(entry);
    if (!this.#running) this.#startNext();
    else if (priority === 'interactive' && this.#running.priority === 'background') {
      this.#running.interrupt();
    }
    return promise;
  }

  #isInteractiveWaiting(): boolean {
    return this.#waiting.some(({ priority }) => priority === 'interactive');
  }

  #startNext(): void {
    if (this.#running) return;
    const interactive = this.#waiting.findIndex(({ priority }) => priority === 'interactive');
    const [next] = this.#waiting.splice(Math.max(0, interactive), 1);
    if (!next) return;
    // Reserved at once, because the task itself starts a moment later.
    this.#running = { priority: next.priority, interrupt: () => undefined };
    next.start();
  }
}
