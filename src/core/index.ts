import { join } from 'node:path';
import { AppError } from '../shared/errors';
import { isNetworkBlocked } from '../node-shared/network-probe';
import type { RpcPeer, ServiceHandlers } from '../node-shared/rpc';
import type { CoreService, HostService, WorkerService } from '../node-shared/services';
import { startBackgroundProcess } from '../node-shared/worker-process';
import { openDatabase } from './db/database';
import { JobQueue } from './jobs/queue';
import { SettingsStore } from './settings';
import { Workers } from './workers';

const { config, log, onConnect, createPeer } = startBackgroundProcess('core');

let host: RpcPeer<HostService> | undefined;
const getHost = () => {
  if (!host) throw new AppError('UNAVAILABLE');
  return host;
};
const workers = new Workers(getHost, (port) => createPeer(port, {}));

const db = openDatabase({
  file: join(config.dataFolder, 'library.db'),
  migrationsFolder: join(config.resourcesFolder, 'drizzle'),
});

const settings = new SettingsStore(db);

const queue = new JobQueue({
  db,
  handlers: {},
  laneLimit: () => 1,
  onChange: () => undefined,
  onUnexpectedError: (job, error) => log.error('job-failed', error, { kind: job.kind }),
});

const handlers: ServiceHandlers<CoreService> = {
  'privacy.check': async () => {
    const check = async (name: 'parser-1' | 'ai') =>
      (await workers.get<WorkerService>(name)).call('isNetworkBlocked', null);
    const [main, core, parser, ai] = await Promise.all([
      getHost().call('isNetworkBlocked', null),
      isNetworkBlocked(),
      check('parser-1'),
      check('ai'),
    ]);
    return { main, core, parser, ai };
  },
  'settings.get': () => settings.current,
  'settings.update': (changes) => settings.update(changes),
};

onConnect((peer, port) => {
  if (peer === 'host') {
    host = createPeer<HostService>(port, handlers);
    settings.watch(({ theme }) => void getHost().call('setTheme', { theme }));
    queue.start();
  } else if (peer !== 'core') {
    workers.connected(peer, port);
  }
});
