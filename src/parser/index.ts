import { isNetworkBlocked } from '../node-shared/network-probe';
import type { ServiceHandlers } from '../node-shared/rpc';
import type { ParserService } from '../node-shared/services';
import { startBackgroundProcess } from '../node-shared/worker-process';
import type { DocumentType } from '../shared/domain/documents';
import { AppError } from '../shared/errors';
import type { Extractor } from './extractor';

const { config, onConnect, createPeer } = startBackgroundProcess('parser');

// pdf.js treats every Electron process except the main one as a browser page. This process has no
// page, so it needs the behaviour for Node.
Object.defineProperty(process, 'type', { value: undefined });

/** Loads each reader when a document first needs it. */
const extractors: Partial<Record<DocumentType, () => Promise<Extractor>>> = {
  pdf: async () => (await import('./pdf')).extractPdf,
  docx: async () => (await import('./docx')).extractDocx,
  xlsx: async () => (await import('./sheet')).extractWorkbook,
  xls: async () => (await import('./sheet')).extractWorkbook,
  csv: async () => (await import('./sheet')).extractCsv,
  txt: async () => (await import('./text')).extractText,
  markdown: async () => (await import('./text')).extractMarkdown,
};

const handlers: ServiceHandlers<ParserService> = {
  isNetworkBlocked: () => isNetworkBlocked(),
  drawPage: async (input) => (await import('./viewer')).drawPage(input),
  readCells: async (input) => (await import('./viewer')).readCells(input),
  extract: async ({ path, name, type }, { signal, emit }) => {
    const load = extractors[type];
    if (!load) throw new AppError('UNSUPPORTED_TYPE');
    const extract = await load();
    return extract(path, { name, signal, emit, resourcesFolder: config.resourcesFolder });
  },
};

onConnect((_peer, port) => createPeer(port, handlers));
