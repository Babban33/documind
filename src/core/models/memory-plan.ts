import type { Hardware } from '../../shared/domain/hardware';
import type { ModelKind, ModelNeeds } from '../../shared/domain/models';
import type { Settings } from '../../shared/domain/settings';
import { AppError } from '../../shared/errors';
import type { Device } from '../../node-shared/inference';
import { isCancellation } from '../../node-shared/rpc';

const gb = 1024 ** 3;

/** Estimates come from the model file and are slightly below what was measured. */
const margin = 1.1;
/** What the inference process uses besides the model. */
const processMemory = 0.15 * gb;
/** Left free, so that the system and other applications keep working. */
const reserve = 0.5 * gb;
/** A longer context needs more memory and is rarely used, so it has to be chosen. */
const defaultContextSize = 8192;

export type ModelLimits = Pick<Settings, 'modelMemoryLimitGb' | 'device' | 'contextSize'>;

export interface PlanRequest {
  kind: ModelKind;
  needs: ModelNeeds;
  hardware: Pick<Hardware, 'memory' | 'gpu'>;
  limits: ModelLimits;
  /** Main memory of the models that stay loaded, in bytes. */
  loaded?: number;
}

/** `required` is what the model needs in total, `memory` its part in the main memory. */
export type ModelPlan =
  | { fits: true; device: Device; contextSize: number; required: number; memory: number }
  /** `too-large`: can never be loaded here. `memory-low`: does not fit at the moment. */
  | { fits: false; reason: 'too-large' | 'memory-low'; required: number };

/** The most memory that all models together may use. */
export function memoryLimit({ total }: Hardware['memory'], limitGb: number): number {
  const automatic = total - Math.max(2 * gb, total / 4);
  return limitGb > 0 ? Math.min(limitGb * gb, total) : automatic;
}

/** Decides where a model runs and with which context, or that it must not be loaded. */
export function planModel({ kind, needs, hardware, limits, loaded = 0 }: PlanRequest): ModelPlan {
  const { memory, gpu } = hardware;
  const required = (contextMemory: number) =>
    (needs.weights + contextMemory) * margin + processMemory;

  const limit = memoryLimit(memory, limits.modelMemoryLimitGb);
  const available = Math.min(limit - loaded, memory.free - reserve);
  const fitsOn = (device: Device, amount: number) => {
    if (device === 'cpu') return amount <= available;
    if (!gpu || amount > gpu.memory.free - reserve) return false;
    return gpu.shared ? amount <= available : processMemory <= available;
  };

  // In tests, graphics that share the main memory were slower than the processor at writing text,
  // but three times faster at creating vectors.
  const isFaster = gpu !== null && (!gpu.shared || kind !== 'llm');
  const useGpu = limits.device === 'gpu' || (limits.device === 'auto' && isFaster);
  const devices: Device[] = useGpu ? ['gpu', 'cpu'] : ['cpu'];

  const wanted = limits.contextSize || defaultContextSize;
  const [smallest, ...larger] = needs.contexts;
  const contexts = [smallest, ...larger.filter(({ size }) => size <= wanted)].reverse();
  for (const device of devices) {
    for (const { size, memory: contextMemory } of contexts) {
      const amount = required(contextMemory);
      if (!fitsOn(device, amount)) continue;
      const mainMemory = device === 'gpu' && !gpu?.shared ? processMemory : amount;
      return { fits: true, device, contextSize: size, required: amount, memory: mainMemory };
    }
  }

  const least = required(smallest.memory);
  return { fits: false, reason: least > limit ? 'too-large' : 'memory-low', required: least };
}

/** Loads a model as planned. If the graphics processor fails, tries again without it. */
export async function loadAsPlanned<Loaded>(
  request: PlanRequest,
  load: (plan: Extract<ModelPlan, { fits: true }>) => Promise<Loaded>,
  onGpuFailed: (error: unknown) => void,
): Promise<Loaded> {
  const plan = planModel(request);
  if (!plan.fits) {
    throw new AppError(plan.reason === 'too-large' ? 'MODEL_TOO_LARGE' : 'MEMORY_LOW');
  }
  try {
    return await load(plan);
  } catch (error) {
    if (plan.device === 'cpu' || isCancellation(error)) throw error;
    onGpuFailed(error);
    return loadAsPlanned(
      { ...request, limits: { ...request.limits, device: 'cpu' } },
      load,
      onGpuFailed,
    );
  }
}
