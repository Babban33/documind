import type { ModelKind } from '../shared/domain/models';

export type Device = 'cpu' | 'gpu';

export interface LoadRequest {
  kind: ModelKind;
  path: string;
  architecture: string;
  device: Device;
  contextSize: number;
  /** Zero lets the engine decide. */
  threads: number;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** The parts of JSON Schema that every engine must follow when it generates structured output. */
export type JsonSchema =
  | { type: 'string' | 'integer' | 'number' | 'boolean' | 'null' }
  | { enum: readonly string[] }
  | { oneOf: readonly JsonSchema[] }
  | { type: 'array'; items: JsonSchema; minItems?: number; maxItems?: number }
  | { type: 'object'; properties: Readonly<Record<string, JsonSchema>> };

export interface GenerateRequest {
  /** Ends with a message of the user. */
  messages: ChatMessage[];
  maxTokens: number;
  temperature: number;
  /** The result is JSON that follows this schema, unless it was cut off at `maxTokens`. */
  schema?: JsonSchema;
}

export interface GenerateResult {
  text: string;
  /** `length`: the text was cut off at `maxTokens` or at the end of the context. */
  stopReason: 'end' | 'length';
  outputTokens: number;
}

export interface GenerateOptions {
  signal?: AbortSignal | undefined;
  /** Receives the text in pieces while it is written. */
  onText?: ((text: string) => void) | undefined;
}

/**
 * Runs local models. The rest of the application only knows this interface, so that another engine
 * can replace the current one. At most one model of each kind is loaded. Callers make one request
 * at a time.
 */
export interface InferenceProvider {
  /** Does nothing if exactly this is loaded. Otherwise replaces the loaded model of its kind. */
  load(request: LoadRequest): Promise<void>;
  unload(kind: ModelKind): Promise<void>;
  countTokens(kind: ModelKind, texts: string[]): Promise<number[]>;
  /** Fails with an `AbortError` when it is cancelled. */
  generate(request: GenerateRequest, options?: GenerateOptions): Promise<GenerateResult>;
  /** Returns vectors with a length of one. Text beyond the context size is ignored. */
  embed(texts: string[]): Promise<Float32Array[]>;
  /** Returns how well each passage answers the query, from 0 to 1. */
  rank(query: string, passages: string[]): Promise<number[]>;
  /** Frees all memory. The next request starts the engine again. */
  stop(): Promise<void>;
}
