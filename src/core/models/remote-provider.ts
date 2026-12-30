import type {
  GenerateOptions,
  GenerateRequest,
  GenerateResult,
  InferenceProvider,
  LoadRequest,
} from '../../node-shared/inference';
import { CancelledError, type RpcPeer } from '../../node-shared/rpc';
import type { AiService } from '../../node-shared/services';
import type { ModelKind } from '../../shared/domain/models';

interface AiProcess {
  /** Starts the process if it is not running. */
  get: () => Promise<RpcPeer<AiService>>;
  stop: () => Promise<void>;
}

/** A step of a large model on a slow computer can take several seconds. */
const silenceLimit = 20_000;

/** Runs models in the AI process, because an engine that runs out of memory ends its process. */
export class RemoteProvider implements InferenceProvider {
  readonly #process: AiProcess;
  readonly #silenceLimit: number;

  constructor(process: AiProcess, silenceLimitMs = silenceLimit) {
    this.#process = process;
    this.#silenceLimit = silenceLimitMs;
  }

  async load(request: LoadRequest): Promise<void> {
    return (await this.#process.get()).call('load', request);
  }

  async unload(kind: ModelKind): Promise<void> {
    return (await this.#process.get()).call('unload', { kind });
  }

  async countTokens(kind: ModelKind, texts: string[]): Promise<number[]> {
    return (await this.#process.get()).call('countTokens', { kind, texts });
  }

  async generate(
    request: GenerateRequest,
    { signal, onText }: GenerateOptions = {},
  ): Promise<GenerateResult> {
    const ai = await this.#process.get();
    let timer: NodeJS.Timeout | undefined;
    // A model file contains a template that is run. If it never ends, only the process can.
    const expectEnd = () => (timer = setTimeout(() => void this.stop(), this.#silenceLimit));
    signal?.addEventListener('abort', expectEnd, { once: true });
    try {
      return await ai.call('generate', request, { signal, onEvent: (text) => onText?.(text) });
    } catch (error) {
      throw signal?.aborted ? new CancelledError() : error;
    } finally {
      signal?.removeEventListener('abort', expectEnd);
      clearTimeout(timer);
    }
  }

  async embed(texts: string[]): Promise<Float32Array[]> {
    return (await this.#process.get()).call('embed', { texts });
  }

  async rank(query: string, passages: string[]): Promise<number[]> {
    return (await this.#process.get()).call('rank', { query, passages });
  }

  stop(): Promise<void> {
    return this.#process.stop();
  }
}
