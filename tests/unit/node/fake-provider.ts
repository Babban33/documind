import { setImmediate, setTimeout } from 'node:timers/promises';
import type {
  GenerateOptions,
  GenerateRequest,
  GenerateResult,
  InferenceProvider,
  JsonSchema,
  LoadRequest,
} from '../../../src/node-shared/inference';
import { CancelledError } from '../../../src/node-shared/rpc';
import type { ModelKind } from '../../../src/shared/domain/models';
import { AppError } from '../../../src/shared/errors';

const dimensions = 64;
const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** The simplest value that follows a schema. */
function example(schema: JsonSchema): unknown {
  if ('enum' in schema) return schema.enum[0];
  if ('oneOf' in schema) return schema.oneOf[0] ? example(schema.oneOf[0]) : null;
  if (schema.type === 'object') {
    return Object.fromEntries(
      Object.entries(schema.properties).map(([name, value]) => [name, example(value)]),
    );
  }
  if (schema.type === 'array') return Array(schema.minItems ?? 0).fill(example(schema.items));
  return { string: '', integer: 0, number: 0, boolean: false, null: null }[schema.type];
}

/** Behaves like an engine but needs no model file. Similar texts get similar vectors. */
export class FakeProvider implements InferenceProvider {
  readonly loaded = new Map<ModelKind, LoadRequest>();
  /** Every request in order, for example "load llm" or "generate". */
  readonly calls: string[] = [];
  /** Replaces the default answer, which repeats the last message. */
  answer: (request: GenerateRequest) => string = ({ messages, schema }) =>
    schema ? JSON.stringify(example(schema)) : `You said: ${messages.at(-1)?.content ?? ''}`;
  /** Milliseconds between the words of an answer. */
  pause = 0;
  /** Called at the start of each request. A test can fail or wait here. */
  before: (call: string, request?: LoadRequest) => Promise<void> | void = () => undefined;

  async #start(call: string, request?: LoadRequest): Promise<void> {
    this.calls.push(call);
    await this.before(call, request);
  }

  async load(request: LoadRequest): Promise<void> {
    if (JSON.stringify(this.loaded.get(request.kind)) === JSON.stringify(request)) return;
    this.loaded.delete(request.kind);
    await this.#start(`load ${request.kind}`, request);
    this.loaded.set(request.kind, request);
  }

  async unload(kind: ModelKind): Promise<void> {
    await this.#start(`unload ${kind}`);
    this.loaded.delete(kind);
  }

  async stop(): Promise<void> {
    await this.#start('stop');
    this.loaded.clear();
  }

  async countTokens(kind: ModelKind, texts: string[]): Promise<number[]> {
    this.#require(kind);
    await this.#start('countTokens');
    return texts.map((text) => wordsOf(text).length);
  }

  async generate(
    request: GenerateRequest,
    { signal, onText }: GenerateOptions = {},
  ): Promise<GenerateResult> {
    const { contextSize } = this.#require('llm');
    await this.#start('generate');
    const promptTokens = request.messages.flatMap(({ content }) => wordsOf(content)).length;
    if (promptTokens >= contextSize) throw new AppError('PROMPT_TOO_LONG');

    const pieces = this.answer(request).match(/\s*\S+\s*$|\s*\S+/g) ?? [];
    const written: string[] = [];
    for (const piece of pieces.slice(0, request.maxTokens)) {
      await (this.pause > 0 ? setTimeout(this.pause) : setImmediate());
      if (signal?.aborted) throw new CancelledError();
      written.push(piece);
      onText?.(piece);
    }
    return {
      text: written.join(''),
      stopReason: written.length < pieces.length ? 'length' : 'end',
      outputTokens: written.length,
    };
  }

  async embed(texts: string[]): Promise<Float32Array[]> {
    this.#require('embedding');
    await this.#start('embed');
    return texts.map((text) => {
      const vector = new Float32Array(dimensions);
      for (const word of wordsOf(text)) {
        const hash = [...word].reduce((sum, letter) => sum * 31 + letter.charCodeAt(0), 7);
        const position = Math.abs(hash) % dimensions;
        vector[position] = (vector[position] ?? 0) + 1;
      }
      const length = Math.hypot(...vector) || 1;
      return vector.map((value) => value / length);
    });
  }

  async rank(query: string, passages: string[]): Promise<number[]> {
    this.#require('reranker');
    await this.#start('rank');
    const wanted = new Set(wordsOf(query));
    return passages.map((passage) => {
      const words = new Set(wordsOf(passage));
      return [...wanted].filter((word) => words.has(word)).length / (wanted.size || 1);
    });
  }

  #require(kind: ModelKind): LoadRequest {
    const request = this.loaded.get(kind);
    if (!request) throw new AppError('UNAVAILABLE');
    return request;
  }
}
