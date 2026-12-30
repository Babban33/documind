import { join } from 'node:path';
import type { ServiceHandlers } from '../node-shared/rpc';
import type { RestoreService } from '../node-shared/services';
import { startBackgroundProcess } from '../node-shared/worker-process';
import { inspectBackup, prepareRestore, prepareReturn } from './backup/restore';

// Checks and copies backups in a process of its own. It also works if the library cannot be
// opened, and the core process stays free while a large database is checked.
const { config, onConnect, createPeer } = startBackgroundProcess('restorer');

const options = {
  dataFolder: config.dataFolder,
  migrationsFolder: join(config.resourcesFolder, 'drizzle'),
};
const handlers: ServiceHandlers<RestoreService> = {
  inspect: ({ path }) => inspectBackup(path),
  prepare: ({ path }, { emit }) => prepareRestore(path, options, (payload) => void emit(payload)),
  prepareReturn: () => prepareReturn(options),
};

onConnect((_peer, port) => createPeer(port, handlers));
