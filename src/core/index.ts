import { join } from 'node:path';
import { AppError } from '../shared/errors';
import { isNetworkBlocked } from '../node-shared/network-probe';
import type { RpcPeer, ServiceHandlers } from '../node-shared/rpc';
import type {
  CoreService,
  HostService,
  ParserService,
  WorkerService,
} from '../node-shared/services';
import { startBackgroundProcess } from '../node-shared/worker-process';
import { openDatabase } from './db/database';
import { ContentStore } from './db/content-store';
import { JobQueue } from './jobs/queue';
import { Extraction } from './library/extraction';
import { FolderScanner } from './library/folder-scanner';
import { Importer } from './library/importer';
import { Library } from './library/library';
import { DocumentViewer } from './library/viewer';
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

const store = new ContentStore(join(config.dataFolder, 'originals'));
const library = new Library(db, store);
const importer = new Importer({ db, store, queue: () => queue });

const scanner = new FolderScanner({ db, importer, ownFolder: config.dataFolder });

const extraction = new Extraction({
  db,
  store,
  parsers: { get: (name) => workers.get(name), stop: (name) => workers.stop(name) },
  onExtracted: () => undefined,
});

const viewer = new DocumentViewer({
  db,
  store,
  library,
  copiesFolder: join(config.dataFolder, 'opened'),
  parser: {
    call: async (method, input) => (await workers.get<ParserService>('viewer')).call(method, input),
    stop: () => workers.stop('viewer'),
  },
});

const notifyInterval = 250;
let notification: NodeJS.Timeout | undefined;
/** Tells the interface that something changed, but not more often than it can draw. */
function libraryChanged(): void {
  notification ??= setTimeout(() => {
    notification = undefined;
    host
      ?.call('sendEvent', { name: 'library.changed', payload: {} })
      .catch((error: unknown) => log.error('event-failed', error));
  }, notifyInterval);
}

const queue: JobQueue = new JobQueue({
  db,
  handlers: {
    scan: scanner.job,
    import: importer.importJob,
    extract: extraction.job,
    // Shares a lane with `import`, so that it never deletes a file that is being added.
    cleanup: { lane: 'files', run: () => library.removeUnusedContent() },
  },
  laneLimit: (lane) => (lane === 'parse' ? settings.current.processingConcurrency : 1),
  onChange: libraryChanged,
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

  importPaths: ({ paths }) => importer.importPaths(paths),
  'import.issues': () => library.issues(),
  'import.clearIssues': () => {
    library.clearIssues();
    libraryChanged();
  },
  'activity.get': () => library.activity(),
  'activity.cancel': () => queue.cancel({ kinds: ['scan', 'import', 'extract'] }),
  'folders.list': () => library.folders(),
  'folders.scan': async ({ folderId }) => {
    await importer.importPaths([library.sourcePathOf(folderId)]);
  },
  'folders.remove': ({ folderId }) => {
    queue.cancel({ kinds: ['scan'] });
    queue.cancel({ documentIds: library.documentIds({ folderId }) });
    library.removeFolder(folderId);
    queue.add({ kind: 'cleanup', key: 'cleanup' });
  },
  'documents.list': ({ filter, offset, limit }) => library.documents(filter, offset, limit),
  'documents.ids': ({ filter }) => library.documentIds(filter),
  'documents.get': ({ documentId }) => library.document(documentId),
  'documents.remove': ({ documentIds }) => {
    queue.cancel({ documentIds });
    library.remove(documentIds);
    queue.add({ kind: 'cleanup', key: 'cleanup' });
  },
  'documents.reprocess': ({ documentIds }) => importer.reprocess(documentIds),

  'viewer.open': ({ documentId, versionNumber, target }) =>
    viewer.open(documentId, versionNumber, target),
  'viewer.segments': ({ offset, limit, ...version }) => viewer.segments(version, offset, limit),
  'viewer.page': ({ page, width, ...version }) => viewer.page(version, page, width),
  'viewer.cells': ({ documentId, versionNumber, ...range }) =>
    viewer.cells({ documentId, versionNumber }, range),
  exportCopy: (version) => viewer.exportCopy(version),
};

onConnect((peer, port) => {
  if (peer === 'host') {
    host = createPeer<HostService>(port, handlers);
    settings.watch(({ theme }) => void getHost().call('setTheme', { theme }));
    queue.add({ kind: 'cleanup', key: 'cleanup' });
    void viewer.prepare();
    void store.prepare().then(() => queue.start());
  } else if (peer !== 'core') {
    workers.connected(peer, port);
  }
});
