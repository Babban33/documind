import { AppError } from '../shared/errors';
import type { RpcPeer, RpcPort, Service } from '../node-shared/rpc';
import type { HostService, WorkerName } from '../node-shared/services';

const startTimeoutMs = 15_000;

/** Starts worker processes when they are first needed, and starts them again after they stop. */
export class Workers {
  readonly #host: () => RpcPeer<HostService>;
  readonly #createPeer: (port: RpcPort) => RpcPeer<Service>;
  readonly #peers = new Map<WorkerName, RpcPeer<Service>>();
  readonly #waiting = new Map<WorkerName, PromiseWithResolvers<RpcPeer<Service>>>();

  constructor(host: () => RpcPeer<HostService>, createPeer: (port: RpcPort) => RpcPeer<Service>) {
    this.#host = host;
    this.#createPeer = createPeer;
  }

  /** Called when the main process connects a new worker. */
  connected(name: WorkerName, port: RpcPort): void {
    const peer = this.#createPeer(port);
    this.#peers.set(name, peer);
    void peer.closed.then(() => {
      if (this.#peers.get(name) === peer) this.#peers.delete(name);
    });
    this.#waiting.get(name)?.resolve(peer);
    this.#waiting.delete(name);
  }

  isRunning(name: WorkerName): boolean {
    return this.#peers.has(name);
  }

  async get<S extends Service>(name: WorkerName): Promise<RpcPeer<S>> {
    const existing = this.#peers.get(name);
    if (existing && !existing.isClosed) return existing as unknown as RpcPeer<S>;

    let waiting = this.#waiting.get(name);
    if (!waiting) {
      waiting = Promise.withResolvers<RpcPeer<Service>>();
      this.#waiting.set(name, waiting);
      const { reject } = waiting;
      const timer = setTimeout(() => {
        this.#waiting.delete(name);
        reject(new AppError('UNAVAILABLE'));
      }, startTimeoutMs);
      void waiting.promise.finally(() => clearTimeout(timer)).catch(() => undefined);
      this.#host().call('startWorker', { name }).catch(reject);
    }
    return (await waiting.promise) as unknown as RpcPeer<S>;
  }

  /** Ends a worker at once, for example when it is stuck. Its open requests fail. */
  async stop(name: WorkerName): Promise<void> {
    this.#peers.get(name)?.close();
    this.#peers.delete(name);
    await this.#host().call('stopWorker', { name });
  }
}
