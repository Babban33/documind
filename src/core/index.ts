import { join } from 'node:path';
import { AppError } from '../shared/errors';
import { isNetworkBlocked } from '../node-shared/network-probe';
import type { RpcPeer, ServiceHandlers } from '../node-shared/rpc';
import type {
  AiService,
  CoreService,
  HostService,
  ParserService,
  WorkerService,
} from '../node-shared/services';
import { startBackgroundProcess } from '../node-shared/worker-process';
import { DataTables } from './analysis/data-tables';
import { compareTables } from './analysis/table-comparison';
import { Answering } from './answering/answering';
import { isCited } from './answering/citation-store';
import { TableQuestions } from './answering/table-questions';
import { Conversations } from './answering/conversations';
import { Backups } from './backup/backups';
import { finishRestore } from './backup/restore';
import { openDatabase } from './db/database';
import { ContentStore } from './db/content-store';
import { Analysis } from './insights/analysis';
import { Comparisons } from './insights/comparisons';
import { FoundValues } from './insights/found-values';
import { Names } from './insights/names';
import { Relations } from './insights/relations';
import { JobQueue } from './jobs/queue';
import { Extraction } from './library/extraction';
import { FolderScanner } from './library/folder-scanner';
import { FolderWatcher } from './library/folder-watcher';
import { Importer } from './library/importer';
import { Languages } from './library/languages';
import { Library } from './library/library';
import { Recognition } from './library/recognition';
import { readOverview } from './library/overview';
import { Storage } from './library/storage';
import { DocumentViewer } from './library/viewer';
import { HardwareDetector } from './models/hardware';
import { Models } from './models/models';
import { RemoteProvider } from './models/remote-provider';
import { AiRuntime } from './models/runtime';
import { Chunking } from './search/chunking';
import { Embeddings } from './search/embeddings';
import { Indexing } from './search/indexing';
import { SearchHistory } from './search/history';
import { KeywordIndex } from './search/keyword-index';
import { Search } from './search/search';
import { ExactVectorIndex } from './search/vector-index';
import { SettingsStore } from './settings';
import { Summaries } from './summaries/summaries';
import { Workers } from './workers';

const { config, log, onConnect, createPeer } = startBackgroundProcess('core');

let host: RpcPeer<HostService> | undefined;
const getHost = () => {
  if (!host) throw new AppError('UNAVAILABLE');
  return host;
};
function sendEvent(event: HostService['sendEvent']['input']): void {
  host?.call('sendEvent', event).catch((error: unknown) => log.error('event-failed', error));
}

const chatChanged = () => sendEvent({ name: 'chat.changed', payload: {} });

const workers = new Workers(getHost, (port) => createPeer(port, {}));

// A restored library is put in place before anything uses the old one.
await finishRestore(config.dataFolder);

const db = openDatabase({
  file: join(config.dataFolder, 'library.db'),
  migrationsFolder: join(config.resourcesFolder, 'drizzle'),
});

const settings = new SettingsStore(db);

const hardware = new HardwareDetector({
  dataFolder: config.dataFolder,
  detectGpu: async () => {
    const ai = await workers.get<AiService>('ai');
    // The first start can take long, but a driver that hangs must not block the models.
    const timer = setTimeout(() => void workers.stop('ai'), 60_000);
    return ai.call('detectGpu', null).finally(() => clearTimeout(timer));
  },
  onGpuFailed: (error) => log.error('gpu-detection-failed', error),
});

const modelStore = new ContentStore(join(config.dataFolder, 'models'));
const models: Models = new Models({
  db,
  store: modelStore,
  inspect: async (path) => (await workers.get<AiService>('ai')).call('inspectModel', { path }),
  detectHardware: () => hardware.detect(),
  settings: () => settings.current,
  memoryInUse: () => ai.memoryInUse,
  unload: (model) => ai.release(model),
});

const ai: AiRuntime = new AiRuntime({
  provider: new RemoteProvider({
    get: () => workers.get<AiService>('ai'),
    stop: () => workers.stop('ai'),
  }),
  requireModel: (kind) => models.require(kind),
  detectHardware: () => hardware.detect(),
  settings: () => settings.current,
  onGpuFailed: (error) => log.error('gpu-failed', error),
});

const store = new ContentStore(join(config.dataFolder, 'originals'));
const library = new Library(db, store);
const storage = new Storage(db, config.dataFolder);
const backups = new Backups({
  db,
  store,
  dataFolder: config.dataFolder,
  queue: () => queue,
});
const importer = new Importer({ db, store, queue: () => queue });

const scanner: FolderScanner = new FolderScanner({
  db,
  importer,
  queue: () => queue,
  ownFolder: config.dataFolder,
  onNewFolder: (folderId) => {
    if (!settings.current.watchNewFolders) return;
    library.setWatched(folderId, true);
    watcher.update(library.watchedPaths());
  },
});
const watcher: FolderWatcher = new FolderWatcher({
  ownFolder: config.dataFolder,
  onChange: (paths) => paths.forEach((path) => scanner.lookForChanges(path)),
  onError: (error) => log.error('watching-failed', error),
});

const extraction = new Extraction({
  db,
  store,
  parsers: { get: (name) => workers.get(name), stop: (name) => workers.stop(name) },
  onExtracted: (documentId, versionId, { pagesToRecognise: pages }) => {
    // The digital text can be searched while its scanned pages are still being read.
    chunking.add(documentId, versionId, 'extracted');
    if (pages.length === 0) return;
    const key = `recognise:${versionId}`;
    queue.add({ kind: 'recognise', key, documentId, payload: { versionId, pages } });
  },
});

const chunking = new Chunking({
  db,
  queue: () => queue,
  onChunked: (documentId, versionId) => {
    indexing.add(documentId, versionId);
    analysis.add(documentId, versionId);
    // Citations show whether their document has changed.
    if (isCited(db, documentId)) chatChanged();
  },
});

const analysis = new Analysis({ db, queue: () => queue });
const relations = new Relations(db, library);
const foundValues = new FoundValues(db, library);

const vectorIndex = new ExactVectorIndex(db);
const embeddings = new Embeddings({ db, runtime: ai });
const indexing = new Indexing({
  db,
  queue: () => queue,
  embeddings,
  index: vectorIndex,
  chosenModel: () => models.default('embedding'),
});
const search = new Search({
  db,
  library,
  keywords: new KeywordIndex(db),
  vectors: vectorIndex,
  embeddings,
  modelByHash: (hash) => models.byHash(hash),
  runtime: ai,
  reranks: () => settings.current.rerankResults && models.default('reranker') !== undefined,
  onFailed: (error) => log.error('search-model-failed', error),
});
const searchHistory = new SearchHistory(db);

const tables = new DataTables(db, library);
const tableQuestions = new TableQuestions({ runtime: ai, tables });

const answering = new Answering({
  runtime: ai,
  search,
  tables: tableQuestions,
  documentIds: (filter) => library.documentIds(filter),
  settings: () => settings.current,
});
const conversations = new Conversations({
  db,
  library,
  answering,
  onProgress: (conversationId, message) =>
    sendEvent({ name: 'chat.progress', payload: { conversationId, message } }),
  onChanged: () => chatChanged(),
  onUnexpectedError: (error) => log.error('answer-failed', error),
});

const summaries = new Summaries({
  db,
  queue: () => queue,
  search,
  runtime: ai,
  chosenModel: () => models.default('llm'),
  temperature: () => settings.current.temperature,
});

const writing = {
  db,
  queue: () => queue,
  runtime: ai,
  chosenModel: () => models.default('llm'),
};
const names = new Names(writing);
const comparisons = new Comparisons({ ...writing, library, search });

const languages = new Languages(join(config.dataFolder, 'languages'));
const recognition = new Recognition({
  db,
  store,
  languages: () => languages.files(settings.current.ocrLanguages),
  reader: {
    get: () => workers.get('recogniser'),
    stop: () => workers.stop('recogniser'),
  },
  onRecognised: (documentId, versionId) => chunking.add(documentId, versionId, 'recognised'),
  onPageFailed: (error) => log.error('page-not-recognised', error),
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
    sendEvent({ name: 'library.changed', payload: {} });
  }, notifyInterval);
}

const queue: JobQueue = new JobQueue({
  db,
  handlers: {
    scan: scanner.job,
    check: scanner.checkJob,
    import: importer.importJob,
    extract: extraction.job,
    recognise: recognition.job,
    chunk: chunking.job,
    embed: indexing.embedJob,
    reindex: indexing.reindexJob,
    analyse: analysis.job,
    summarise: summaries.job,
    names: names.job,
    compare: comparisons.job,
    backup: backups.job,
    // Shares a lane with `import`, so that it never deletes a file that is being added.
    cleanup: {
      lane: 'files',
      run: async () => {
        await library.removeUnusedContent();
        vectorIndex.prune();
        summaries.removeUnused();
        comparisons.removeUnused();
      },
    },
  },
  laneLimit: (lane) => (lane === 'parse' ? settings.current.processingConcurrency : 1),
  onChange: libraryChanged,
  onUnexpectedError: (job, error) => log.error('job-failed', error, { kind: job.kind }),
});

/** Work that a person started, directly or by adding documents. */
const visibleWork = [
  'scan',
  'check',
  'import',
  'extract',
  'recognise',
  'chunk',
  'embed',
  'reindex',
  'analyse',
  'summarise',
  'names',
  'compare',
  'backup',
];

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
  'settings.update': (changes) => {
    if (changes.keepSearchHistory === false) searchHistory.clear();
    return settings.update(changes);
  },
  'hardware.get': () => hardware.detect(),
  'overview.get': () => readOverview(db),

  'storage.get': () => storage.measure(),
  'storage.removeUnusedVersions': () => {
    storage.removeUnusedVersions();
    queue.add({ kind: 'cleanup', key: 'cleanup' });
  },
  'storage.removeUpdateCopies': () => storage.removeUpdateCopies(),
  'storage.removePrevious': () => storage.removePrevious(),

  createBackup: ({ folder }) => backups.start(folder),
  'backup.get': () => backups.state(),
  'backup.cancel': () => backups.cancel(),

  importPaths: ({ paths }) => importer.importPaths(paths),
  'import.issues': () => library.issues(),
  'import.clearIssues': () => {
    library.clearIssues();
    libraryChanged();
  },
  'activity.get': () => library.activity(),
  'activity.cancel': () => void queue.cancel({ kinds: visibleWork }),
  'folders.list': () => library.folders(),
  'folders.scan': ({ folderId }) => scanner.lookForChanges(library.sourcePathOf(folderId)),
  'folders.watch': ({ folderId, watched }) => {
    library.setWatched(folderId, watched);
    watcher.update(library.watchedPaths());
    // Changes from before this moment would stay unnoticed.
    if (watched) scanner.lookForChanges(library.sourcePathOf(folderId));
    libraryChanged();
  },
  'folders.remove': ({ folderId }) => {
    void queue.cancel({ kinds: ['scan'] });
    void queue.cancel({ documentIds: library.documentIds({ folderId }) });
    library.removeFolder(folderId);
    watcher.update(library.watchedPaths());
    queue.add({ kind: 'cleanup', key: 'cleanup' });
    chatChanged();
  },
  'documents.list': ({ filter, offset, limit }) => library.documents(filter, offset, limit),
  'documents.ids': ({ filter }) => library.documentIds(filter),
  'documents.get': ({ documentId }) => library.document(documentId),
  'documents.related': ({ documentId }) => relations.related(documentId),
  'documents.remove': ({ documentIds }) => {
    void queue.cancel({ documentIds });
    library.remove(documentIds);
    queue.add({ kind: 'cleanup', key: 'cleanup' });
    chatChanged();
  },
  'documents.reprocess': ({ documentIds }) => importer.reprocess(documentIds),

  addModels: async ({ paths, copy }) => {
    const result = await models.add(paths, copy);
    indexing.update();
    return result;
  },
  'models.list': () => models.list(),
  'models.available': () => ({
    llm: models.default('llm') !== undefined,
    embedding: models.default('embedding') !== undefined,
    reranker: models.default('reranker') !== undefined,
  }),
  'models.setDefault': ({ modelId }) => {
    models.setDefault(modelId);
    indexing.update();
  },
  'models.remove': async ({ modelId }) => {
    await models.remove(modelId);
    indexing.update();
  },

  'languages.list': () => languages.list(),
  'languages.remove': async ({ code }) => {
    await languages.remove(code);
    const remaining = settings.current.ocrLanguages.filter((used) => used !== code);
    settings.update({ ocrLanguages: remaining.length > 0 ? remaining : ['eng'] });
  },
  addLanguage: async ({ path }) => {
    const code = await languages.add(path);
    settings.update({ ocrLanguages: [...new Set([...settings.current.ocrLanguages, code])] });
  },

  'search.run': (request) => {
    if (settings.current.keepSearchHistory) searchHistory.add(request.query);
    return search.run(request);
  },
  'search.history': () => searchHistory.list(),
  'search.clearHistory': () => searchHistory.clear(),

  'summary.get': (target) => summaries.get(target),
  'summary.write': (target) => summaries.write(target),
  'summary.stop': (target) => summaries.stop(target),

  'topics.get': ({ folderId }) => relations.topics(folderId),
  'shared.list': ({ documentId, offset, limit }) =>
    relations.sharedTexts({ documentId }, offset, limit),
  'shared.passages': ({ firstId, secondId }) => relations.passages(firstId, secondId),
  'values.list': ({ offset, limit, ...filter }) => foundValues.list(filter, offset, limit),
  'values.sources': ({ kind, key, documentId }) => foundValues.sources(kind, key, documentId),
  'names.get': ({ documentId }) => names.get(documentId),
  'names.find': ({ documentId }) => names.find(documentId),
  'names.stop': ({ documentId }) => names.stop(documentId),
  'comparison.get': ({ documentIds }) => comparisons.get(documentIds),
  'comparison.facts': async ({ documentIds }) => {
    const ids = documentIds.toSorted((a, b) => a - b);
    const compared = await compareTables(tables, ids);
    return {
      fields: foundValues.compare(ids),
      charts: compared.map(({ chart }) => chart),
      sharedTexts: relations.sharedTexts({ documentIds: ids }, 0, 10).items,
    };
  },
  'comparison.write': ({ documentIds, aspects }) => comparisons.write(documentIds, aspects),
  'comparison.stop': ({ documentIds }) => comparisons.stop(documentIds),

  'tables.list': ({ offset, limit, ...filter }) => tables.list(filter, offset, limit),
  'tables.get': ({ tableId }) => tables.get(tableId),
  'tables.rows': ({ tableId, offset, limit }) => tables.rows(tableId, offset, limit),
  'tables.summary': ({ tableId }) => tables.summary(tableId),
  'tables.trend': ({ tableId, trend }) => tables.trend(tableId, trend),
  'tables.chart': ({ tableId, chart }) => tables.chart(tableId, chart),
  'tables.interpret': ({ tableId, text }) =>
    tableQuestions.interpret(text, tables.get(tableId), { priority: 'interactive' }),
  'tables.confirm': ({ tableId }) => tables.confirm(tableId),
  'tables.remove': ({ tableId }) => tables.remove(tableId),

  'chat.list': () => conversations.list(),
  'chat.get': ({ conversationId }) => conversations.get(conversationId),
  'chat.ask': (question) => conversations.ask(question),
  'chat.stop': ({ conversationId }) => conversations.stop(conversationId),
  'chat.retry': ({ conversationId }) => conversations.retry(conversationId),
  'chat.rename': ({ conversationId, title }) => conversations.rename(conversationId, title),
  'chat.removeAll': () => conversations.removeAll(),
  'chat.remove': ({ conversationId }) => conversations.remove(conversationId),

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
    // After a crash, an answer that was being written is stored as stopped.
    chatChanged();
    settings.watch(({ theme, zoom }) => void getHost().call('setAppearance', { theme, zoom }));
    queue.add({ kind: 'cleanup', key: 'cleanup' });
    void viewer.prepare();
    void modelStore.prepare();
    void store.prepare().then(() => {
      queue.start();
      indexing.update();
      analysis.update();
      scanner.lookForAllChanges();
      watcher.update(library.watchedPaths());
    });
  } else if (peer !== 'core') {
    workers.connected(peer, port);
  }
});
