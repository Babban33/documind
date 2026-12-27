import { tmpdir } from 'node:os';
import { expect, test, vi } from 'vitest';
import { HardwareDetector } from '../../../src/core/models/hardware';

const detector = (detectGpu: () => Promise<never> | Promise<null>) => {
  const onGpuFailed = vi.fn();
  const hardware = new HardwareDetector({ dataFolder: tmpdir(), detectGpu, onGpuFailed });
  return { hardware, onGpuFailed };
};

test('describes this computer', async () => {
  const { memory, ...facts } = await detector(() => Promise.resolve(null)).hardware.detect();
  expect(memory.total).toBeGreaterThan(memory.free);
  expect(memory.free).toBeGreaterThan(0);
  expect(facts.freeDisk).toBeGreaterThan(0);
  expect(facts.threads).toBeGreaterThan(0);
  expect(facts.os).not.toBe('');
  expect(facts.processor).not.toBe('');
});

test('works without graphics if looking for it fails, and does not try again', async () => {
  const detectGpu = vi.fn(() => Promise.reject(new Error('driver')));
  const { hardware, onGpuFailed } = detector(detectGpu);
  expect((await hardware.detect()).gpu).toBeNull();
  expect((await hardware.detect()).gpu).toBeNull();
  expect(detectGpu).toHaveBeenCalledOnce();
  expect(onGpuFailed).toHaveBeenCalledOnce();
});
