import type { ExtractionPart, ExtractionResult } from '../shared/domain/extraction';

export interface ExtractionContext {
  signal: AbortSignal;
  emit: (part: ExtractionPart) => void;
  /** Name of the document. The stored copy has another file name. */
  name: string;
  /** Folder with the application's own read-only files. */
  resourcesFolder: string;
}

export type Extractor = (path: string, context: ExtractionContext) => Promise<ExtractionResult>;

/** Removes characters that have no visible form and would disturb search. */
export function cleanText(text: string): string {
  // eslint-disable-next-line no-control-regex -- these characters are the ones to remove
  return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufeff]/g, '');
}
