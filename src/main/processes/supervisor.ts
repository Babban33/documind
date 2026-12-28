import { join } from 'node:path';
import { MessageChannelMain, utilityProcess, type UtilityProcess } from 'electron';
import type { Logger } from '../../node-shared/logger';
import { type CallContext, RpcPeer } from '../../node-shared/rpc';
import type { ConnectMessage, WorkerName } from '../../node-shared/services';
import type { ProcessConfig } from '../../node-shared/worker-process';
import type { CoreService } from '../../node-shared/services';

const restartWindowMs = 60_000;
const maximumRestarts = 3;
/**
 * A document must not use up the memory of the computer. A reader that needs more than 2 GB ends,
 * and its document is reported as one that cannot be read.
 */
const parserMemoryLimit = '--js-flags=--max-old-space-size=2048';

interface SupervisorOptions {
  config: ProcessConfig;
  log: Logger;
  /** Requests from the core process that the supervisor does not answer itself. */
  handlers: Record<string, (input: never, context: CallContext) => unknown>;
  /** Called when the core process keeps failing and will not be started again. */
  onGiveUp: () => void;
}

/** Starts the background processes, connects them and restarts the core process after a crash. */
export class Supervisor {
  readonly #options: SupervisorOptions;
  readonly #workers = new Map<WorkerName, UtilityProcess>();
  #core: { process: UtilityProcess; peer: RpcPeer<CoreService> } | undefined;
  #crashes: number[] = [];
  #stopping = false;
  #isEnding = false;

  constructor(options: SupervisorOptions) {
    this.#options = options;
  }

  get core(): RpcPeer<CoreService> {
    if (!this.#core) throw new Error('The core process was not started');
    return this.#core.peer;
  }

  start(): void {
    const child = this.#fork('core', 'core');
    const { port1, port2 } = new MessageChannelMain();
    this.#connect(child, 'host', port2);
    const peer = new RpcPeer<CoreService>(
      port1,
      {
        ...this.#options.handlers,
        startWorker: ({ name }: { name: WorkerName }) => this.#startWorker(name),
        stopWorker: ({ name }: { name: WorkerName }) => this.#stopWorker(name),
      },
      (method, error) => this.#options.log.error('host-request-failed', error, { method }),
    );
    this.#core = { process: child, peer };
    child.once('exit', (code) => this.#coreExited(code));
  }

  /** Starts everything again after all processes have closed their files. */
  async restart(): Promise<void> {
    await this.#stopAll();
    this.#workers.clear();
    this.#crashes = [];
    if (this.#isEnding) return;
    this.#stopping = false;
    this.start();
  }

  /** Stops everything before the application ends. */
  stop(): Promise<void> {
    this.#isEnding = true;
    return this.#stopAll();
  }

  async #stopAll(): Promise<void> {
    this.#stopping = true;
    const processes = [...this.#workers.values()];
    if (this.#core) processes.push(this.#core.process);
    await Promise.all(
      processes.map(
        (child) =>
          new Promise<void>((resolve) => {
            child.once('exit', () => resolve());
            if (!child.kill()) resolve();
          }),
      ),
    );
  }

  #fork(entry: 'core' | 'parser' | 'ai', name: string): UtilityProcess {
    const child = utilityProcess.fork(
      join(import.meta.dirname, `${entry}.js`),
      [`--config=${JSON.stringify(this.#options.config)}`, `--name=${name}`],
      {
        serviceName: `DocuMind ${name}`,
        stdio: 'ignore',
        ...(entry === 'parser' ? { execArgv: [parserMemoryLimit] } : {}),
      },
    );
    return child;
  }

  #connect(child: UtilityProcess, peer: ConnectMessage['peer'], port: Electron.MessagePortMain) {
    child.postMessage({ type: 'connect', peer } satisfies ConnectMessage, [port]);
  }

  #startWorker(name: WorkerName): void {
    if (!this.#core || this.#workers.has(name)) return;
    const child = this.#fork(name === 'ai' ? 'ai' : 'parser', name);
    this.#workers.set(name, child);
    child.once('exit', (code) => {
      this.#options.log.info('worker-exited', { name, code });
      if (this.#workers.get(name) === child) this.#workers.delete(name);
    });
    const { port1, port2 } = new MessageChannelMain();
    this.#connect(child, 'core', port1);
    this.#connect(this.#core.process, name, port2);
  }

  async #stopWorker(name: WorkerName): Promise<void> {
    const child = this.#workers.get(name);
    if (!child) return;
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    if (child.kill()) await exited;
  }

  #coreExited(code: number): void {
    if (this.#stopping) return;
    this.#options.log.info('core-exited', { code });
    // Workers only serve the core process that they were connected to.
    for (const worker of this.#workers.values()) worker.kill();
    this.#workers.clear();

    const now = Date.now();
    this.#crashes = [...this.#crashes.filter((time) => now - time < restartWindowMs), now];
    if (this.#crashes.length > maximumRestarts) this.#options.onGiveUp();
    else this.start();
  }
}
