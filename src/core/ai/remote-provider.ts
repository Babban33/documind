import type {
  GenerateOptions,
  GenerateRequest,
  GenerateResult,
  InferenceProvider,
  LoadRequest,
} from '../../node-shared/inference';
import type { RpcPeer } from '../../node-shared/rpc';
import type { AiService } from '../../node-shared/services';
import type { ModelKind } from '../../shared/domain/models';

interface AiProcess {
  /** Starts the process if it is not running. */
  get: () => Promise<RpcPeer<AiService>>;
  stop: () => Promise<void>;
}

/** Runs models in the AI process, because an engine that runs out of memory ends its process. */
export class RemoteProvider implements InferenceProvider {
  readonly #process: AiProcess;

  constructor(process: AiProcess) {
    this.#process = process;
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
    return ai.call('generate', request, { signal, onEvent: (text) => onText?.(text) });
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
