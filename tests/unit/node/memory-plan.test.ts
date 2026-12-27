import { expect, test, vi } from 'vitest';
import { CancelledError } from '../../../src/node-shared/rpc';
import {
  loadAsPlanned,
  type ModelLimits,
  planModel,
  type PlanRequest,
} from '../../../src/core/models/memory-plan';

const gb = 1024 ** 3;
type Hardware = PlanRequest['hardware'];

const automatic: ModelLimits = { modelMemoryLimitGb: 0, device: 'auto', contextSize: 0 };
/** Sizes that were measured for models with two, four and thirty billion parameters. */
const model = (weights: number): PlanRequest['needs'] => ({
  weights: weights * gb,
  contexts: [
    { size: 2048, memory: 0.54 * gb },
    { size: 4096, memory: 0.57 * gb },
    { size: 8192, memory: 0.62 * gb },
    { size: 32_768, memory: 0.92 * gb },
  ],
});
const small = model(1.2);
const medium = model(2.5);
const large = model(18);

const memory = (total: number, free: number) => ({ total: total * gb, free: free * gb });
const office: Hardware = {
  memory: memory(12, 4),
  gpu: { name: 'Integrated', memory: memory(6, 5), shared: true },
};
const workstation: Hardware = {
  memory: memory(64, 50),
  gpu: { name: 'Dedicated', memory: memory(24, 23), shared: false },
};
const old: Hardware = { memory: memory(4, 1.5), gpu: null };

test.each([
  ['a small model on an office computer', small, office, 'cpu', 8192],
  ['a small model on a workstation', small, workstation, 'gpu', 8192],
  ['a large model on a workstation', large, workstation, 'gpu', 8192],
])('loads %s', (_name, needs, hardware, device, contextSize) => {
  const plan = planModel({ kind: 'llm', needs, hardware, limits: automatic });
  expect(plan).toMatchObject({ fits: true, device, contextSize });
});

test('uses the main memory if the graphics memory is too small', () => {
  const gpu = { name: 'Small', memory: memory(8, 7), shared: false };
  const plan = planModel({
    kind: 'llm',
    needs: large,
    hardware: { ...workstation, gpu },
    limits: automatic,
  });
  expect(plan).toMatchObject({ fits: true, device: 'cpu' });
});

test('uses shared graphics for vectors, and for text only if the user chooses it', () => {
  const limits: ModelLimits = { ...automatic, device: 'gpu' };
  expect(planModel({ kind: 'llm', needs: small, hardware: office, limits })).toMatchObject({
    device: 'gpu',
  });
  const embedding = { kind: 'embedding' as const, needs: model(0.1), hardware: office };
  expect(planModel({ ...embedding, limits: automatic })).toMatchObject({ device: 'gpu' });
  expect(planModel({ ...embedding, limits: { ...automatic, device: 'cpu' } })).toMatchObject({
    device: 'cpu',
  });
  const busy = { ...office, memory: memory(12, 1) };
  expect(planModel({ kind: 'llm', needs: small, hardware: busy, limits })).toMatchObject({
    fits: false,
  });
});

test('tells a model that never fits from one that does not fit now', () => {
  const plan = (needs: PlanRequest['needs'], hardware: Hardware) =>
    planModel({ kind: 'llm', needs, hardware, limits: automatic });
  expect(plan(large, office)).toMatchObject({ fits: false, reason: 'too-large' });
  expect(plan(medium, old)).toMatchObject({ fits: false, reason: 'too-large' });
  expect(plan(medium, { ...office, memory: memory(12, 3) })).toMatchObject({
    fits: false,
    reason: 'memory-low',
  });
});

test('respects the limits of the user', () => {
  const plan = (limits: Partial<ModelLimits>, loaded = 0) =>
    planModel({
      kind: 'llm',
      needs: small,
      hardware: workstation,
      limits: { ...automatic, device: 'cpu', ...limits },
      loaded,
    });
  expect(plan({ contextSize: 32_768 })).toMatchObject({ contextSize: 32_768 });
  expect(plan({ contextSize: 5000 })).toMatchObject({ contextSize: 4096 });
  expect(plan({ contextSize: 1024 })).toMatchObject({ contextSize: 2048 });
  expect(plan({ modelMemoryLimitGb: 1 })).toMatchObject({ fits: false, reason: 'too-large' });
  expect(plan({ modelMemoryLimitGb: 3 })).toMatchObject({ fits: true });
  expect(plan({ modelMemoryLimitGb: 3 }, 2 * gb)).toMatchObject({
    fits: false,
    reason: 'memory-low',
  });
});

test('uses a shorter context if memory is low', () => {
  const hardware = { ...office, memory: memory(12, 2.62) };
  const plan = planModel({ kind: 'llm', needs: small, hardware, limits: automatic });
  expect(plan).toMatchObject({ fits: true, contextSize: 4096 });
});

test('loads on the processor after the graphics processor failed', async () => {
  const failure = new Error('driver');
  const load = vi.fn(({ device }: { device: string }) =>
    device === 'gpu' ? Promise.reject(failure) : Promise.resolve(device),
  );
  const onGpuFailed = vi.fn();
  const request = { kind: 'llm' as const, needs: small, hardware: workstation, limits: automatic };
  await expect(loadAsPlanned(request, load, onGpuFailed)).resolves.toBe('cpu');
  expect(onGpuFailed).toHaveBeenCalledExactlyOnceWith(failure);

  load.mockClear();
  load.mockRejectedValue(new CancelledError());
  await expect(loadAsPlanned(request, load, onGpuFailed)).rejects.toThrow(CancelledError);
  expect(load).toHaveBeenCalledOnce();
});

test('does not load a model that does not fit', async () => {
  const load = vi.fn();
  const request = { kind: 'llm' as const, needs: large, hardware: office, limits: automatic };
  await expect(loadAsPlanned(request, load, vi.fn())).rejects.toMatchObject({
    code: 'MODEL_TOO_LARGE',
  });
  expect(load).not.toHaveBeenCalled();
});
