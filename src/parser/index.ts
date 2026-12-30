import { constants, setPriority } from 'node:os';
import { isNetworkBlocked } from '../node-shared/network-probe';
import type { ServiceHandlers } from '../node-shared/rpc';
import type { ParserService } from '../node-shared/services';
import { startBackgroundProcess } from '../node-shared/worker-process';
import type { DocumentType } from '../shared/domain/documents';
import { AppError } from '../shared/errors';
import { isCancellation } from '../node-shared/rpc';
import type { Extractor } from './extractor';

const { config, log, onConnect, createPeer } = startBackgroundProcess('parser');

// The user's own work comes first. Only the viewer has someone waiting for it.
const { PRIORITY_BELOW_NORMAL, PRIORITY_LOW, PRIORITY_NORMAL } = constants.priority;
const priorities: Record<string, number> = { viewer: PRIORITY_NORMAL, recogniser: PRIORITY_LOW };
const name = process.argv.find((value) => value.startsWith('--name='))?.slice('--name='.length);
setPriority(priorities[name ?? ''] ?? PRIORITY_BELOW_NORMAL);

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
  image: async () => (await import('./image')).extractImage,
  txt: async () => (await import('./text')).extractText,
  markdown: async () => (await import('./text')).extractMarkdown,
};

const handlers: ServiceHandlers<ParserService> = {
  isNetworkBlocked: () => isNetworkBlocked(),
  drawPage: async (input) => (await import('./viewer')).drawPage(input),
  recognise: async ({ path, type, page, languages, known }) => {
    const { drawFile, openOnce } = await import('./open-file');
    const { hashPicture, pageWidth, recognise } = await import('./ocr');
    const picture = await drawFile(await openOnce(path, type), page, pageWidth);
    const pictureHash = hashPicture(picture, languages);
    if (known.includes(pictureHash)) return { pictureHash };
    return { pictureHash, result: await recognise(picture, languages) };
  },
  readCells: async (input) => (await import('./viewer')).readCells(input),
  extract: async ({ path, name, type }, { signal, emit }) => {
    const load = extractors[type];
    if (!load) throw new AppError('UNSUPPORTED_TYPE');
    const extract = await load();
    try {
      return await extract(path, {
        name,
        signal,
        emit,
        resourcesFolder: config.resourcesFolder,
      });
    } catch (error) {
      if (error instanceof AppError || isCancellation(error)) throw error;
      // The file has a form that its reader did not expect. Reading it again would not help.
      log.error('reading-failed', error, { type });
      throw new AppError('FILE_DAMAGED');
    }
  },
};

onConnect((_peer, port) => createPeer(port, handlers));
