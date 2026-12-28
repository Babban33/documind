import { expect, onTestFinished, test, vi } from 'vitest';
import type { Model } from '../../../src/core/models/models';
import { PriorityLock } from '../../../src/core/models/priority-lock';
import { AiRuntime } from '../../../src/core/models/runtime';
import type { Gpu } from '../../../src/shared/domain/hardware';
import type { ModelKind } from '../../../src/shared/domain/models';
import { defaultSettings, type Settings } from '../../../src/shared/domain/settings';
import { AppError } from '../../../src/shared/errors';
import { FakeProvider } from './fake-provider';

const gb = 1024 ** 3;
const dedicated: Gpu = { name: 'Test', memory: { total: 16 * gb, free: 15 * gb }, shared: false };

const model = (kind: ModelKind, weights: number): Model => ({
  id: 1,
  kind,
  name: kind,
  path: `${kind}.gguf`,
  managed: false,
  hash: kind.repeat(3),
  size: 1,
  metadata: {
    kind,
    architecture: 'test',
    title: null,
    license: null,
    contextLength: 8192,
    dimensions: 8,
    needs: { weights: weights * gb, contexts: [{ size: 4096, memory: 0 }] },
  },
  isDefault: true,
  createdAt: new Date(0),
});

function setUp({ gpu = null as Gpu | null, total = 16, weights = 1 } = {}) {
  const provider = new FakeProvider();
  let settings: Settings = defaultSettings;
  const used = () => [...provider.loaded.keys()].length * weights * gb;
  const onGpuFailed = vi.fn();
  const runtime = new AiRuntime({
    provider,
    requireModel: (kind) => model(kind, weights),
    detectHardware: () =>
      Promise.resolve({
        os: '',
        processor: '',
        threads: 4,
        memory: { total: total * gb, free: total * gb - used() },
        freeDisk: 0,
        gpu,
      }),
    settings: () => settings,
    onGpuFailed,
  });
  onTestFinished(() => runtime.stop());
  const change = (changes: Partial<Settings>) => (settings = { ...settings, ...changes });
  return { provider, runtime, change, onGpuFailed };
}

const question = (content = 'hello') => ({
  messages: [{ role: 'user' as const, content }],
  maxTokens: 5000,
  temperature: 0,
});
const interactive = { priority: 'interactive' } as const;
const background = { priority: 'background' } as const;

test('loads a model once and again after its settings changed', async () => {
  const { provider, runtime, change } = setUp();
  const onLoading = vi.fn();
  await runtime.generate(question(), { ...interactive, onLoading });
  await runtime.generate(question(), { ...interactive, onLoading });
  expect(provider.calls).toEqual(['load llm', 'generate', 'generate']);
  expect(onLoading).toHaveBeenCalledOnce();

  change({ theme: 'dark' });
  await runtime.generate(question(), interactive);
  change({ cpuThreads: 2 });
  await runtime.generate(question(), interactive);
  expect(provider.calls.slice(3)).toEqual(['generate', 'unload llm', 'load llm', 'generate']);
  expect(provider.loaded.get('llm')?.threads).toBe(2);
});

test('models take turns if the memory is not enough for all', async () => {
  const { provider, runtime } = setUp({ total: 6, weights: 3 });
  await runtime.embed(['a'], interactive);
  await runtime.generate(question(), interactive);
  expect([...provider.loaded.keys()]).toEqual(['llm']);
  const large = setUp({ total: 6, weights: 30 });
  await expect(large.runtime.embed(['a'], interactive)).rejects.toMatchObject({
    code: 'MODEL_TOO_LARGE',
  });
  expect(large.provider.calls).toEqual([]);
});

test('continues on the processor after the graphics processor failed', async () => {
  const { provider, runtime, onGpuFailed } = setUp({ gpu: dedicated });
  provider.before = (_call, request) => {
    if (request?.device === 'gpu') throw new AppError('MODEL_FAILED');
  };
  await runtime.generate(question(), interactive);
  await runtime.embed(['a'], interactive);
  expect(onGpuFailed).toHaveBeenCalledOnce();
  expect(provider.loaded.get('llm')?.device).toBe('cpu');
});

test('explains a crash and recovers from it', async () => {
  const { provider, runtime } = setUp({ gpu: dedicated });
  await runtime.generate(question(), interactive);
  expect(provider.loaded.get('llm')?.device).toBe('gpu');

  provider.before = () => {
    provider.loaded.clear();
    throw new AppError('UNAVAILABLE');
  };
  await expect(runtime.generate(question(), interactive)).rejects.toMatchObject({
    code: 'MODEL_FAILED',
  });
  provider.before = () => undefined;
  await runtime.generate(question(), interactive);
  expect(provider.loaded.get('llm')?.device).toBe('cpu');

  // The process was started again between two requests.
  provider.loaded.clear();
  await runtime.generate(question(), interactive);
  expect(provider.loaded.has('llm')).toBe(true);
});

test('frees the memory when nothing was asked for a while', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  const { provider, runtime, change } = setUp();
  change({ unloadAfterMinutes: 5 });
  await runtime.generate(question(), interactive);
  await vi.advanceTimersByTimeAsync(4 * 60_000);
  await runtime.generate(question(), interactive);
  await vi.advanceTimersByTimeAsync(4 * 60_000);
  expect(provider.loaded.size).toBe(1);
  await vi.advanceTimersByTimeAsync(2 * 60_000);
  expect(provider.calls.at(-1)).toBe('stop');
  expect(provider.loaded.size).toBe(0);
});

test('a question interrupts background work, which then starts again', async () => {
  const { runtime, provider } = setUp();
  provider.answer = ({ messages }) => 'word '.repeat(messages[0]?.content === 'long' ? 3000 : 2);
  const finished: string[] = [];
  const work = runtime.generate(question('long'), background).then((result) => {
    finished.push('background');
    return result;
  });
  await vi.waitFor(() => expect(provider.calls).toContain('generate'), { interval: 1 });
  await runtime.generate(question('short'), interactive).then(() => finished.push('question'));
  expect((await work).outputTokens).toBe(3000);
  expect(finished).toEqual(['question', 'background']);
  expect(provider.calls.filter((call) => call === 'generate')).toHaveLength(3);
});

test('closes the file of a model', async () => {
  const { runtime, provider } = setUp();
  await runtime.generate(question(), interactive);
  await runtime.release({ ...model('llm', 1), hash: 'another' });
  expect(provider.loaded.size).toBe(1);
  await runtime.release(model('llm', 1));
  expect(provider.loaded.size).toBe(0);
});

test('the lock keeps order and lets waiting work be cancelled', async () => {
  const lock = new PriorityLock();
  const order: string[] = [];
  const task = (name: string) => () => {
    order.push(name);
    return new Promise<void>((resolve) => setTimeout(resolve, 5));
  };
  const cancelled = new AbortController();
  const all = [
    lock.run('interactive', task('first')),
    lock.run('background', task('background')),
    lock.run('interactive', task('second')),
    lock.run('interactive', task('never'), cancelled.signal),
    lock.run('interactive', task('third')),
  ];
  cancelled.abort();
  const results = await Promise.allSettled(all);
  expect(results.map(({ status }) => status)).toEqual([
    'fulfilled',
    'fulfilled',
    'fulfilled',
    'rejected',
    'fulfilled',
  ]);
  expect(order).toEqual(['first', 'second', 'third', 'background']);
});

test('tells how much memory the loaded models use', async () => {
  const { runtime } = setUp({ gpu: dedicated });
  expect(runtime.memoryInUse).toEqual({ main: 0, gpu: 0 });
  await runtime.generate(question(), interactive);
  // The process itself needs a little main memory, the model is on the graphics processor.
  const { main, gpu } = runtime.memoryInUse;
  expect(main).toBeLessThan(0.5 * gb);
  expect(gpu).toBeGreaterThan(gb);
  await runtime.stop();
  expect(runtime.memoryInUse).toEqual({ main: 0, gpu: 0 });
});
