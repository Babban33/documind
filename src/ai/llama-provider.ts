import type {
  ChatHistoryItem,
  ChatWrapper,
  LlamaContextSequence,
  LlamaEmbeddingContext,
  LlamaModel,
  LlamaRankingContext,
} from 'node-llama-cpp';
import type {
  ChatMessage,
  GenerateOptions,
  GenerateRequest,
  GenerateResult,
  InferenceProvider,
  JsonSchema,
  LoadRequest,
} from '../node-shared/inference';
import { CancelledError } from '../node-shared/rpc';
import type { ModelKind } from '../shared/domain/models';
import { AppError } from '../shared/errors';
import { getEngine } from './engine';

type Contexts = {
  llm: { sequence: LlamaContextSequence; chatWrapper: ChatWrapper | 'auto' };
  embedding: LlamaEmbeddingContext;
  reranker: LlamaRankingContext;
};
interface Loaded<Kind extends ModelKind = ModelKind> {
  request: LoadRequest;
  model: LlamaModel;
  context: Contexts[Kind];
}

/** Room for the marks that a chat format adds to each message. */
const tokensPerMessage = 8;
const minimumAnswerTokens = 64;

/** Runs GGUF models with llama.cpp. */
export class LlamaProvider implements InferenceProvider {
  readonly #loaded = new Map<ModelKind, Loaded>();
  readonly #reportFailure: (error: unknown) => void;

  constructor(reportFailure: (error: unknown) => void) {
    this.#reportFailure = reportFailure;
  }

  async load(request: LoadRequest): Promise<void> {
    const existing = this.#loaded.get(request.kind);
    if (existing && isSame(existing.request, request)) return;
    await this.unload(request.kind);

    const { InsufficientMemoryError } = await import('node-llama-cpp');
    let model: LlamaModel | undefined;
    try {
      const engine = await getEngine(request.device);
      model = await engine.loadModel({
        modelPath: request.path,
        gpuLayers: request.device === 'gpu' ? 'max' : 0,
      });
      const context = await createContext(model, request);
      this.#loaded.set(request.kind, { request, model, context });
    } catch (error) {
      await model?.dispose();
      this.#reportFailure(error);
      const code = error instanceof InsufficientMemoryError ? 'MEMORY_LOW' : 'MODEL_FAILED';
      throw new AppError(code, { cause: error });
    }
  }

  async unload(kind: ModelKind): Promise<void> {
    const loaded = this.#loaded.get(kind);
    this.#loaded.delete(kind);
    await loaded?.model.dispose();
  }

  async stop(): Promise<void> {
    for (const kind of [...this.#loaded.keys()]) await this.unload(kind);
  }

  countTokens(kind: ModelKind, texts: string[]): Promise<number[]> {
    const { model } = this.#get(kind);
    return Promise.resolve(texts.map((text) => model.tokenize(text).length));
  }

  async generate(
    { messages, maxTokens, temperature, schema }: GenerateRequest,
    { signal, onText }: GenerateOptions = {},
  ): Promise<GenerateResult> {
    const { model, context, request } = this.#get('llm');
    const last = messages.at(-1);
    if (last?.role !== 'user') throw new Error('The last message must come from the user');
    const promptTokens = messages.reduce(
      (total, { content }) => total + model.tokenize(content).length + tokensPerMessage,
      0,
    );
    const room = request.contextSize - promptTokens;
    if (room < minimumAnswerTokens) throw new AppError('PROMPT_TOO_LONG');

    const { LlamaChatSession } = await import('node-llama-cpp');
    const session = new LlamaChatSession({
      contextSequence: context.sequence,
      chatWrapper: context.chatWrapper,
      autoDisposeSequence: false,
    });
    try {
      session.setChatHistory(messages.slice(0, -1).map(toHistoryItem));
      let outputTokens = 0;
      const { responseText, stopReason } = await session.promptWithMeta(last.content, {
        maxTokens: Math.min(maxTokens, room),
        temperature,
        ...(signal ? { signal } : {}),
        ...(onText ? { onTextChunk: onText } : {}),
        ...(schema ? { grammar: await createGrammar(model, schema) } : {}),
        onToken: (tokens) => (outputTokens += tokens.length),
      });
      return {
        text: responseText,
        stopReason: stopReason === 'maxTokens' ? 'length' : 'end',
        outputTokens,
      };
    } catch (error) {
      if (signal?.aborted) throw new CancelledError();
      throw error;
    } finally {
      session.dispose();
    }
  }

  async embed(texts: string[]): Promise<Float32Array[]> {
    const { model, context, request } = this.#get('embedding');
    const vectors: Float32Array[] = [];
    for (const text of texts) {
      // The engine adds a mark at the start and at the end, and needs one free place.
      const tokens = model.tokenize(text).slice(0, request.contextSize - 3);
      vectors.push(normalise((await context.getEmbeddingFor(tokens)).vector));
    }
    return vectors;
  }

  async rank(query: string, passages: string[]): Promise<number[]> {
    const { model, context, request } = this.#get('reranker');
    const room = request.contextSize - model.tokenize(query).length - tokensPerMessage;
    if (room < 1) throw new AppError('PROMPT_TOO_LONG');
    const fitting = passages.map((passage) => {
      const tokens = model.tokenize(passage);
      return tokens.length > room ? model.detokenize(tokens.slice(0, room)) : passage;
    });
    return context.rankAll(query, fitting);
  }

  #get<Kind extends ModelKind>(kind: Kind): Loaded<Kind> {
    const loaded = this.#loaded.get(kind);
    // The process was started again after the model was loaded.
    if (!loaded) throw new AppError('UNAVAILABLE');
    return loaded as Loaded<Kind>;
  }
}

function isSame(a: LoadRequest, b: LoadRequest): boolean {
  return (Object.keys(a) as (keyof LoadRequest)[]).every((key) => a[key] === b[key]);
}

async function createContext(
  model: LlamaModel,
  { kind, architecture, contextSize, threads }: LoadRequest,
): Promise<Contexts[ModelKind]> {
  const options = { contextSize, ...(threads > 0 ? { threads } : {}) };
  if (kind === 'embedding') return model.createEmbeddingContext(options);
  if (kind === 'reranker') return model.createRankingContext(options);
  const context = await model.createContext(options);
  return { sequence: context.getSequence(), chatWrapper: await chatWrapperFor(architecture) };
}

/** Other formats are recognised from the model. These would first write their thoughts. */
async function chatWrapperFor(architecture: string): Promise<ChatWrapper | 'auto'> {
  const { QwenChatWrapper } = await import('node-llama-cpp');
  if (architecture.startsWith('qwen35')) {
    return new QwenChatWrapper({ variation: '3.5', thoughts: 'discourage' });
  }
  if (architecture.startsWith('qwen3')) {
    return new QwenChatWrapper({ variation: '3', thoughts: 'discourage' });
  }
  return 'auto';
}

async function createGrammar(model: LlamaModel, schema: JsonSchema) {
  type EngineSchema = Parameters<typeof model.llama.createGrammarForJsonSchema>[0];
  return model.llama.createGrammarForJsonSchema(schema as EngineSchema);
}

function toHistoryItem({ role, content }: ChatMessage): ChatHistoryItem {
  if (role === 'assistant') return { type: 'model', response: [content] };
  return { type: role, text: content };
}

function normalise(values: readonly number[]): Float32Array {
  const length = Math.hypot(...values) || 1;
  return Float32Array.from(values, (value) => value / length);
}
