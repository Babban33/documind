export interface Capacity {
  total: number;
  free: number;
}

export interface Gpu {
  name: string;
  memory: Capacity;
  /** The graphics processor uses the main memory instead of its own. */
  shared: boolean;
}

/** What this computer offers. All sizes are in bytes. */
export interface Hardware {
  os: string;
  processor: string;
  threads: number;
  memory: Capacity;
  /** Free space on the disk that holds the library. */
  freeDisk: number;
  /** Null if there is none that DocuMind can use. */
  gpu: Gpu | null;
}
