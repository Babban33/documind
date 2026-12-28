import type {
  GenerateRequest,
  GenerateResult,
  InferenceProvider,
  LoadRequest,
} from '../../node-shared/inference';
import type { Hardware } from '../../shared/domain/hardware';
import type { ModelKind } from '../../shared/domain/models';
import type { Settings } from '../../shared/domain/settings';
import { AppError } from '../../shared/errors';
import { loadAsPlanned } from './memory-plan';
import type { Model } from './models';
import { type Priority, PriorityLock } from './priority-lock';

interface RuntimeOptions {
  provider: InferenceProvider;
  /** Returns the chosen model, or fails if there is none. */
  requireModel: (kind: ModelKind) => Model;
  detectHardware: () => Promise<Hardware>;
  settings: () => Settings;
  onGpuFailed: (error: unknown) => void;
}

export interface UseOptions {
  priority: Priority;
  /** Used instead of the chosen model. */
  model?: Model;
  signal?: AbortSignal | undefined;
  /** Called if a model has to be loaded first, which can take several seconds. */
  onLoading?: (() => void) | undefined;
}

interface Loaded {
  /** Identifies the model and the settings that it was loaded with. */
  key: string;
  request: LoadRequest;
  /** Main memory in bytes. */
  memory: number;
  /** Memory of the graphics processor in bytes. */
  gpuMemory: number;
}

/** Loads the chosen models when they are needed and frees their memory when they are not. */
export class AiRuntime {
  readonly #options: RuntimeOptions;
  readonly #lock = new PriorityLock();
  readonly #loaded = new Map<ModelKind, Loaded>();
  #gpuFailed = false;
  #idleTimer: NodeJS.Timeout | undefined;

  constructor(options: RuntimeOptions) {
    this.#options = options;
  }

  /** Background text is not streamed, because an interruption starts it again. */
  generate(
    request: GenerateRequest,
    options: UseOptions & { onText?: (text: string) => void },
  ): Promise<GenerateResult> {
    const { onText } = options;
    return this.#use('llm', options, (_model, signal) =>
      this.#options.provider.generate(request, { signal, onText }),
    );
  }

  embed(texts: string[], options: UseOptions): Promise<Float32Array[]> {
    return this.#use('embedding', options, () => this.#options.provider.embed(texts));
  }

  rank(query: string, passages: string[], options: UseOptions): Promise<number[]> {
    return this.#use('reranker', options, () => this.#options.provider.rank(query, passages));
  }

  /** Returns the size of the context as well, which depends on the free memory. */
  countTokens(
    kind: ModelKind,
    texts: string[],
    options: UseOptions,
  ): Promise<{ counts: number[]; contextSize: number }> {
    return this.#use(kind, options, async ({ request }) => ({
      counts: await this.#options.provider.countTokens(kind, texts),
      contextSize: request.contextSize,
    }));
  }

  /** Memory that becomes free when the loaded models are not needed any more. */
  get memoryInUse(): { main: number; gpu: number } {
    const loaded = [...this.#loaded.values()];
    return {
      main: loaded.reduce((total, { memory }) => total + memory, 0),
      gpu: loaded.reduce((total, { gpuMemory }) => total + gpuMemory, 0),
    };
  }

  /** Closes the file of a model. */
  async release({ kind, hash }: Model): Promise<void> {
    await this.#lock.run('interactive', async () => {
      if (this.#loaded.get(kind)?.key.startsWith(hash)) await this.#unload(kind);
    });
  }

  async stop(): Promise<void> {
    clearTimeout(this.#idleTimer);
    this.#loaded.clear();
    await this.#options.provider.stop();
  }

  #use<Value>(
    kind: ModelKind,
    { priority, signal, onLoading, model }: UseOptions,
    work: (loaded: Loaded, signal: AbortSignal) => Promise<Value>,
  ): Promise<Value> {
    return this.#lock.run(
      priority,
      async (taskSignal) => {
        clearTimeout(this.#idleTimer);
        try {
          const loaded = await this.#ensureLoaded(
            model ?? this.#options.requireModel(kind),
            onLoading,
          );
          taskSignal.throwIfAborted();
          return await work(loaded, taskSignal);
        } catch (error) {
          throw this.#explain(kind, error);
        } finally {
          this.#stopWhenIdle();
        }
      },
      signal,
    );
  }

  async #ensureLoaded(model: Model, onLoading?: () => void): Promise<Loaded> {
    const { provider, settings } = this.#options;
    const { kind } = model;
    const { cpuThreads: threads, modelMemoryLimitGb, contextSize, ...current } = settings();
    const limits = {
      modelMemoryLimitGb,
      device: this.#gpuFailed ? 'cpu' : current.device,
      // The setting is about answers. Passages always fit into the automatic size.
      contextSize: kind === 'llm' ? contextSize : 0,
    } as const;
    const key = `${model.hash} ${model.path} ${threads} ${JSON.stringify(limits)}`;

    const existing = this.#loaded.get(kind);
    if (existing?.key === key) {
      // Loads it again if the process was started again in the meantime.
      await provider.load(existing.request);
      return existing;
    }
    onLoading?.();
    if (existing) await this.#unload(kind);

    const load = async () => {
      return loadAsPlanned(
        {
          kind,
          needs: model.metadata.needs,
          hardware: await this.#options.detectHardware(),
          limits,
          loaded: this.memoryInUse.main,
        },
        async ({ device, contextSize: size, required, memory }) => {
          const { architecture } = model.metadata;
          const request = { kind, path: model.path, architecture, device, threads };
          const loaded = {
            key,
            request: { ...request, contextSize: size },
            memory,
            gpuMemory: device === 'gpu' ? required : 0,
          };
          await provider.load(loaded.request);
          return loaded;
        },
        (error) => this.#gpuDidFail(error),
      );
    };
    let loaded: Loaded;
    try {
      loaded = await load();
    } catch (error) {
      const isLow = error instanceof AppError && error.code === 'MEMORY_LOW';
      if (!isLow || this.#loaded.size === 0) throw error;
      // Models can take turns if there is no room for all of them.
      for (const other of [...this.#loaded.keys()]) await this.#unload(other);
      loaded = await load();
    }
    this.#loaded.set(kind, loaded);
    return loaded;
  }

  async #unload(kind: ModelKind): Promise<void> {
    this.#loaded.delete(kind);
    await this.#options.provider.unload(kind);
  }

  #gpuDidFail(error: unknown): void {
    this.#gpuFailed = true;
    this.#options.onGpuFailed(error);
  }

  /** The process ends if the engine runs out of memory or crashes. The next request restarts it. */
  #explain(kind: ModelKind, error: unknown): unknown {
    if (!(error instanceof AppError) || error.code !== 'UNAVAILABLE') return error;
    if (this.#loaded.get(kind)?.request.device === 'gpu') this.#gpuDidFail(error);
    this.#loaded.clear();
    return new AppError('MODEL_FAILED', { cause: error });
  }

  #stopWhenIdle(): void {
    clearTimeout(this.#idleTimer);
    this.#idleTimer = setTimeout(
      () => void this.#lock.run('background', () => this.stop()),
      this.#options.settings().unloadAfterMinutes * 60_000,
    );
    // A waiting timer must not keep the process running.
    this.#idleTimer.unref();
  }
}
