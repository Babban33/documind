import type { Result } from './contract';

export const REQUEST_CHANNEL = 'documind:request';
export const EVENT_CHANNEL = 'documind:event';
export const DROP_CHANNEL = 'documind:drop';

/** The complete API that the preload script exposes as `window.documind`. */
export interface Bridge {
  request(method: string, input: unknown): Promise<Result<unknown>>;
  /**
   * Adds files and folders that the user dropped. The preload script reads the paths from the
   * browser's own file objects, so the interface cannot name a path itself.
   */
  importDropped(files: File[]): Promise<Result<unknown>>;
  /** Returns a function that stops listening. */
  onEvent(listener: (name: string, payload: unknown) => void): () => void;
}
