import { readFile, statfs } from 'node:fs/promises';
import { availableParallelism, cpus, freemem, platform, totalmem, version } from 'node:os';
import type { Gpu, Hardware } from '../../shared/domain/hardware';

interface HardwareOptions {
  dataFolder: string;
  /** Looks for a graphics processor in the AI process, because a bad driver can end a process. */
  detectGpu: () => Promise<Gpu | null>;
  onGpuFailed: (error: unknown) => void;
}

export class HardwareDetector {
  readonly #options: HardwareOptions;
  #gpu: Gpu | null | undefined;

  constructor(options: HardwareOptions) {
    this.#options = options;
  }

  async detect(): Promise<Hardware> {
    const [os, gpu, { bavail, bsize }] = await Promise.all([
      systemName(),
      this.#detectGpu(),
      statfs(this.#options.dataFolder),
    ]);
    return {
      os,
      processor: cpus()[0]?.model.trim() ?? 'Unknown',
      threads: availableParallelism(),
      memory: { total: totalmem(), free: freemem() },
      freeDisk: bavail * bsize,
      gpu,
    };
  }

  async #detectGpu(): Promise<Gpu | null> {
    // Shared memory is part of the main memory, which is measured each time.
    if (this.#gpu === null || this.#gpu?.shared) return this.#gpu;
    try {
      this.#gpu = await this.#options.detectGpu();
    } catch (error) {
      this.#options.onGpuFailed(error);
      this.#gpu = null;
    }
    return this.#gpu;
  }
}

async function systemName(): Promise<string> {
  if (platform() !== 'linux') return version();
  const release = await readFile('/etc/os-release', 'utf8').catch(() => '');
  return /^PRETTY_NAME="?([^"\n]+)/m.exec(release)?.[1] ?? 'Linux';
}
