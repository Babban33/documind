import type { Result } from './contract';

export const REQUEST_CHANNEL = 'documind:request';
export const EVENT_CHANNEL = 'documind:event';

/** The complete API that the preload script exposes as `window.documind`. */
export interface Bridge {
  request(method: string, input: unknown): Promise<Result<unknown>>;
  /** Returns a function that stops listening. */
  onEvent(listener: (name: string, payload: unknown) => void): () => void;
}
