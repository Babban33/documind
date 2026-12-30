import type { Llama } from 'node-llama-cpp';
import type { Device } from '../node-shared/inference';
import type { Gpu } from '../shared/domain/hardware';

const engines = new Map<Device, Promise<Llama>>();

/** Starts the inference engine. It never downloads or compiles anything. */
export function getEngine(device: Device): Promise<Llama> {
  let engine = engines.get(device);
  if (!engine) {
    engine = start(device);
    engines.set(device, engine);
    engine.catch(() => engines.delete(device));
  }
  return engine;
}

async function start(device: Device): Promise<Llama> {
  // Loaded on demand, so that a missing native library does not end the process.
  const { getLlama, LlamaLogLevel } = await import('node-llama-cpp');
  return getLlama({
    gpu: device === 'gpu' ? 'auto' : false,
    build: 'never',
    skipDownload: true,
    logLevel: LlamaLogLevel.error,
  });
}

export async function detectGpu(): Promise<Gpu | null> {
  const engine = await getEngine('gpu');
  if (!engine.gpu) return null;
  const [names, { total, free, unifiedSize }] = await Promise.all([
    engine.getGpuDeviceNames(),
    engine.getVramState(),
  ]);
  return {
    name: names.join(', '),
    memory: { total, free },
    shared: unifiedSize > total / 2,
  };
}
