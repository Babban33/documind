import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { BackupDetails } from '@shared/domain/backup';
import { AppError } from '@shared/errors';
import { MessageChannelMain, utilityProcess, type UtilityProcess } from 'electron';
import type { Logger } from '../../node-shared/logger';
import { restoreFolders } from '../../node-shared/restore-folders';
import { RpcPeer } from '../../node-shared/rpc';
import type { ConnectMessage, RestoreService } from '../../node-shared/services';
import type { ProcessConfig } from '../../node-shared/worker-process';

interface RestorerOptions {
  config: ProcessConfig;
  log: Logger;
  /** Lets the user choose the folder of a backup. */
  chooseFolder: () => Promise<string | undefined>;
  /** The value is null when the work has ended. */
  onProgress: (value: number | null) => void;
  /** Starts the core process again, which puts the prepared library in place. */
  restart: () => Promise<void>;
}

/** Restores backups with a process that exists only while it is needed. */
export class Restorer {
  readonly #options: RestorerOptions;
  /** The interface never sees or gives paths, so the choice is kept here. */
  #chosen: string | undefined;
  #process: UtilityProcess | undefined;
  #isCancelled = false;

  constructor(options: RestorerOptions) {
    this.#options = options;
  }

  /** Removes what is left of a restore that did not come to its end. */
  async clean(): Promise<void> {
    const folder = join(this.#options.config.dataFolder, restoreFolders.incomplete);
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  }

  /** Returns null if the user chose no folder. */
  async choose(): Promise<BackupDetails | null> {
    const path = await this.#options.chooseFolder();
    if (!path) return null;
    const details = await this.#run((peer) => peer.call('inspect', { path }));
    this.#chosen = path;
    return details;
  }

  /** Replaces the library with the chosen backup. Returns false if the user stopped it. */
  async restore(): Promise<boolean> {
    const path = this.#chosen;
    if (!path) throw new AppError('INVALID_REQUEST');
    const { onProgress } = this.#options;
    return this.#replace((peer) => peer.call('prepare', { path }, { onEvent: onProgress }));
  }

  /** Goes back to the library that the last restored backup replaced. */
  async goBack(): Promise<boolean> {
    return this.#replace((peer) => peer.call('prepareReturn', null));
  }

  cancel(): void {
    this.#isCancelled = true;
    this.#process?.kill();
  }

  async #replace(prepare: (peer: RpcPeer<RestoreService>) => Promise<void>): Promise<boolean> {
    this.#isCancelled = false;
    try {
      await this.#run(prepare);
    } catch (error) {
      if (!this.#isCancelled) throw error;
      await this.clean();
      return false;
    } finally {
      this.#options.onProgress(null);
    }
    await this.#options.restart();
    return true;
  }

  async #run<Value>(work: (peer: RpcPeer<RestoreService>) => Promise<Value>): Promise<Value> {
    if (this.#process) throw new AppError('UNAVAILABLE');
    const { config, log } = this.#options;
    const child = utilityProcess.fork(
      join(import.meta.dirname, 'restorer.js'),
      [`--config=${JSON.stringify(config)}`, '--name=restorer'],
      { serviceName: 'DocuMind restorer', stdio: 'ignore' },
    );
    this.#process = child;
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    const { port1, port2 } = new MessageChannelMain();
    child.postMessage({ type: 'connect', peer: 'host' } satisfies ConnectMessage, [port2]);
    const peer = new RpcPeer<RestoreService>(port1, {}, (method, error) =>
      log.error('restorer-request-failed', error, { method }),
    );
    // The connection does not end by itself if the process never got its end.
    void exited.then(() => peer.close());
    try {
      return await work(peer);
    } finally {
      child.kill();
      await exited;
      this.#process = undefined;
    }
  }
}
