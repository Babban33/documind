import type { DocumentType } from '../shared/domain/documents';
import type { ExtractionPart, ExtractionResult } from '../shared/domain/extraction';
import type { ImportResult } from '../shared/domain/library';
import type { Settings } from '../shared/domain/settings';
import type { AppEvents, EventName, Method, Output, ParsedInput } from '../shared/ipc/contract';

export const parserNames = ['parser-1', 'parser-2', 'parser-3', 'parser-4'] as const;
export type ParserName = (typeof parserNames)[number];
export type WorkerName = ParserName | 'ai';

/** Requests from the interface that the main process answers itself. */
export type HostMethod = 'app.info' | 'import.chooseFiles' | 'import.chooseFolder';
/** Requests from the interface that the main process passes to the core process. */
export type CoreMethod = Exclude<Method, HostMethod>;

/** What the core process answers. */
export type CoreService = {
  [M in CoreMethod]: { input: ParsedInput<M>; output: Output<M> };
} & {
  /** Adds files and folders. The paths come from the user's own choice in the main process. */
  importPaths: { input: { paths: string[] }; output: ImportResult };
};

/** What the main process answers for the core process. */
export type HostService = {
  startWorker: { input: { name: WorkerName }; output: void };
  stopWorker: { input: { name: WorkerName }; output: void };
  isNetworkBlocked: { input: null; output: boolean };
  setTheme: { input: { theme: Settings['theme'] }; output: void };
  sendEvent: {
    input: { [E in EventName]: { name: E; payload: AppEvents[E] } }[EventName];
    output: void;
  };
};

/** What every worker process answers. */
export type WorkerService = {
  isNetworkBlocked: { input: null; output: boolean };
};

export type ParserService = WorkerService & {
  extract: {
    input: { path: string; name: string; type: DocumentType };
    output: ExtractionResult;
    event: ExtractionPart;
  };
};

/** Sent with a message port when two processes are connected. */
export interface ConnectMessage {
  type: 'connect';
  peer: 'host' | 'core' | WorkerName;
}
