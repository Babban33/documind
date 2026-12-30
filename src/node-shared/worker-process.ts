import { net as electronNet } from 'electron';
import { createLogger, type Logger } from './logger';
import { blockNetworkAccess, NetworkBlockedError } from './network-guard';
import { type CallContext, RpcPeer, type RpcPort, type Service } from './rpc';
import type { ConnectMessage } from './services';

export interface ProcessConfig {
  logsFolder: string;
  /** Folder for the library and everything else the application stores. */
  dataFolder: string;
  /** Folder with the application's own read-only files. */
  resourcesFolder: string;
}

export interface BackgroundProcess {
  config: ProcessConfig;
  log: Logger;
  /** Calls the listener whenever the main process connects this process to another one. */
  onConnect: (listener: (peer: ConnectMessage['peer'], port: RpcPort) => void) => void;
  createPeer: <Remote extends Service>(
    port: RpcPort,
    handlers: Record<string, (input: never, context: CallContext) => unknown>,
  ) => RpcPeer<Remote>;
}

function readConfig(): ProcessConfig {
  const argument = process.argv.find((value) => value.startsWith('--config='));
  if (!argument) throw new Error('The process was started without its configuration');
  return JSON.parse(argument.slice('--config='.length)) as ProcessConfig;
}

/** Sets up what every background process needs: no network access, safe logs and connections. */
export function startBackgroundProcess(name: string): BackgroundProcess {
  const config = readConfig();
  const log = createLogger(config.logsFolder, name);

  const reportBlocked = (kind: string) => log.info('network-blocked', { kind });
  blockNetworkAccess(reportBlocked);
  // Electron's own client does not use Node's network modules.
  const refuse = () => {
    reportBlocked('electron');
    throw new NetworkBlockedError();
  };
  Object.assign(electronNet, { fetch: refuse, request: refuse });

  const stop = (event: string) => (error: unknown) => {
    log.error(event, error);
    process.exit(1);
  };
  process.on('uncaughtException', stop('uncaught-exception'));
  process.on('unhandledRejection', stop('unhandled-rejection'));
  log.info('started');

  return {
    config,
    log,
    onConnect: (listener) => {
      process.parentPort.on('message', ({ data, ports: [port] }) => {
        if (port) listener((data as ConnectMessage).peer, port);
      });
    },
    createPeer: (port, handlers) =>
      new RpcPeer(port, handlers, (method, error) =>
        log.error('request-failed', error, { method }),
      ),
  };
}
