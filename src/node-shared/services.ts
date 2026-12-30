import type { BackupDetails } from '../shared/domain/backup';
import type { DocumentType } from '../shared/domain/documents';
import type { ExtractionPart, ExtractionResult } from '../shared/domain/extraction';
import type { Gpu } from '../shared/domain/hardware';
import type { ImportResult } from '../shared/domain/library';
import type { TextBox } from '../shared/domain/location';
import type { AddModelsResult, ModelFacts, ModelKind } from '../shared/domain/models';
import type { Settings } from '../shared/domain/settings';
import type { ViewedCells, ViewedPage } from '../shared/domain/viewer';
import type { AppEvents, EventName, Method, Output, ParsedInput } from '../shared/ipc/contract';
import type { GenerateRequest, GenerateResult, LoadRequest } from './inference';

export const parserNames = ['parser-1', 'parser-2', 'parser-3', 'parser-4'] as const;
export type ParserName = (typeof parserNames)[number];
/**
 * `viewer` reads pages and cells for the screen, so that background work never delays it.
 * `recogniser` reads the text in pictures.
 */
export type WorkerName = ParserName | 'viewer' | 'recogniser' | 'ai';

/** Requests from the interface that the main process answers itself. */
export type HostMethod =
  | 'app.info'
  | 'app.memory'
  | 'backup.create'
  | 'restore.choose'
  | 'restore.start'
  | 'restore.goBack'
  | 'restore.cancel'
  | 'import.chooseFiles'
  | 'import.chooseFolder'
  | 'languages.choose'
  | 'models.choose'
  | 'viewer.openExternally';
/** Requests from the interface that the main process passes to the core process. */
export type CoreMethod = Exclude<Method, HostMethod>;

/** What the core process answers. */
export type CoreService = {
  [M in CoreMethod]: { input: ParsedInput<M>; output: Output<M> };
} & {
  /** Adds files and folders. The paths come from the user's own choice in the main process. */
  importPaths: { input: { paths: string[] }; output: ImportResult };
  /** Makes a backup in a folder that the user chose. */
  createBackup: { input: { folder: string }; output: void };
  /** Installs a language file that the user chose. */
  addLanguage: { input: { path: string }; output: void };
  /** Adds model files, and every model inside the given folders. */
  addModels: { input: { paths: string[]; copy: boolean }; output: AddModelsResult };
  /** Makes a temporary copy of a stored document and returns its path. */
  exportCopy: { input: { documentId: number; versionNumber: number }; output: string };
};

/** What the main process answers for the core process. */
export type HostService = {
  startWorker: { input: { name: WorkerName }; output: void };
  stopWorker: { input: { name: WorkerName }; output: void };
  isNetworkBlocked: { input: null; output: boolean };
  setAppearance: { input: Pick<Settings, 'theme' | 'zoom'>; output: void };
  sendEvent: {
    input: { [E in EventName]: { name: E; payload: AppEvents[E] } }[EventName];
    output: void;
  };
};

/** What every worker process answers. */
export type WorkerService = {
  isNetworkBlocked: { input: null; output: boolean };
};

export type AiService = WorkerService & {
  /** Null if there is no graphics processor that the engine can use. */
  detectGpu: { input: null; output: Gpu | null };
  /** Describes a model file without loading it. */
  inspectModel: { input: { path: string }; output: ModelFacts };
  // See `InferenceProvider`.
  load: { input: LoadRequest; output: void };
  unload: { input: { kind: ModelKind }; output: void };
  countTokens: { input: { kind: ModelKind; texts: string[] }; output: number[] };
  generate: { input: GenerateRequest; output: GenerateResult; event: string };
  embed: { input: { texts: string[] }; output: Float32Array[] };
  rank: { input: { query: string; passages: string[] }; output: number[] };
};

/** What the process that exists only while a backup is restored answers. */
export type RestoreService = {
  inspect: { input: { path: string }; output: BackupDetails };
  /** Copies a backup next to the library and checks it. Sends its progress from 0 to 1. */
  prepare: { input: { path: string }; output: void; event: number };
  prepareReturn: { input: null; output: void };
};

/** A language file of the Tesseract project, which can be compressed. */
export interface LanguageFile {
  code: string;
  path: string;
}

export interface RecognisedText {
  text: string;
  boxes: TextBox[];
}

interface StoredFile {
  path: string;
  type: DocumentType;
}

export type ParserService = WorkerService & {
  /** Draws a page of a PDF file, or an image. */
  drawPage: {
    input: StoredFile & { page: number; width: number };
    output: Pick<ViewedPage, 'image' | 'width' | 'height'>;
  };
  /** Finds the text in an image or in the picture of a page. */
  recognise: {
    input: StoredFile & {
      page: number;
      languages: LanguageFile[];
      /** Pictures whose text is known already. */
      known: string[];
    };
    /** There is no result if the picture is known. */
    output: { pictureHash: string; result?: RecognisedText };
  };
  readCells: {
    input: StoredFile & { sheet: string | undefined; firstRow: number; rowCount: number };
    output: ViewedCells;
  };
  extract: {
    input: StoredFile & { name: string };
    output: ExtractionResult;
    event: ExtractionPart;
  };
};

/** Sent with a message port when two processes are connected. */
export interface ConnectMessage {
  type: 'connect';
  peer: 'host' | 'core' | WorkerName;
}
