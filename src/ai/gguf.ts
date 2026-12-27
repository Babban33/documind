import { type FileHandle, open } from 'node:fs/promises';
import { AppError } from '../shared/errors';

export type MetadataValue = string | number | bigint | boolean;

export interface GgufHeader {
  /** Single values only. Lists, such as the words of the tokenizer, are checked and left out. */
  metadata: Map<string, MetadataValue>;
  /** Where the weights start in the file. */
  dataStart: number;
  size: number;
}

// Far above what real models use, but low enough that a hostile file cannot exhaust the memory.
const limits = {
  entries: 10_000,
  tensors: 100_000,
  dimensions: 4,
  nameLength: 65_535,
  /** Longest text that is kept. Longer ones are skipped. */
  keptLength: 4096,
  headerSize: 512 * 1024 ** 2,
};

const stringType = 8;
const arrayType = 9;
const numberReaders: Record<number, [size: number, read: (bytes: Buffer) => MetadataValue]> = {
  0: [1, (bytes) => bytes.readUInt8()],
  1: [1, (bytes) => bytes.readInt8()],
  2: [2, (bytes) => bytes.readUInt16LE()],
  3: [2, (bytes) => bytes.readInt16LE()],
  4: [4, (bytes) => bytes.readUInt32LE()],
  5: [4, (bytes) => bytes.readInt32LE()],
  6: [4, (bytes) => bytes.readFloatLE()],
  7: [1, (bytes) => bytes.readUInt8() !== 0],
  10: [8, (bytes) => bytes.readBigUInt64LE()],
  11: [8, (bytes) => bytes.readBigInt64LE()],
  12: [8, (bytes) => bytes.readDoubleLE()],
};

/**
 * Checks the whole header of a model file before the native engine sees it. Every length in the
 * header is untrusted, so nothing is read or reserved that the file does not contain.
 */
export async function readGgufHeader(path: string): Promise<GgufHeader> {
  const file = await open(path);
  try {
    return await new HeaderReader(file, (await file.stat()).size).read();
  } finally {
    await file.close();
  }
}

const damaged = () => new AppError('MODEL_INVALID');

class HeaderReader {
  readonly #file: FileHandle;
  readonly #size: number;
  #window: Buffer = Buffer.alloc(0);
  #windowStart = 0;
  #position = 0;

  constructor(file: FileHandle, size: number) {
    this.#file = file;
    this.#size = size;
  }

  async read(): Promise<GgufHeader> {
    if ((await this.#take(4)).toString('latin1') !== 'GGUF') throw damaged();
    const version = (await this.#take(4)).readUInt32LE();
    if (version !== 2 && version !== 3) throw new AppError('MODEL_UNSUPPORTED');
    const tensorCount = await this.#length(limits.tensors);
    const entryCount = await this.#length(limits.entries);
    if (tensorCount === 0) throw damaged();

    const metadata = new Map<string, MetadataValue>();
    for (let index = 0; index < entryCount; index += 1) {
      const key = await this.#name();
      const value = await this.#value((await this.#take(4)).readUInt32LE());
      if (value !== undefined) metadata.set(key, value);
    }

    let lastOffset = 0;
    for (let index = 0; index < tensorCount; index += 1) {
      await this.#name();
      const dimensions = (await this.#take(4)).readUInt32LE();
      if (dimensions > limits.dimensions) throw damaged();
      await this.#take(dimensions * 8 + 4);
      lastOffset = Math.max(lastOffset, await this.#length(this.#size));
    }

    const alignment = Number(metadata.get('general.alignment') ?? 32);
    if (!Number.isInteger(alignment) || alignment < 1 || alignment > 65_536) throw damaged();
    const dataStart = Math.ceil(this.#position / alignment) * alignment;
    if (dataStart + lastOffset >= this.#size) throw damaged();
    return { metadata, dataStart, size: this.#size };
  }

  /** Returns undefined for values that are not kept. */
  async #value(type: number): Promise<MetadataValue | undefined> {
    if (type === stringType) {
      const length = await this.#length(limits.headerSize);
      if (length <= limits.keptLength) return (await this.#take(length)).toString('utf8');
      this.#skip(length);
      return undefined;
    }
    if (type === arrayType) {
      const itemType = (await this.#take(4)).readUInt32LE();
      const count = await this.#length(limits.headerSize);
      if (itemType === stringType) {
        for (let index = 0; index < count; index += 1) {
          this.#skip(await this.#length(limits.headerSize));
        }
      } else {
        const [size] = numberReaders[itemType] ?? [];
        if (!size) throw damaged();
        this.#skip(count * size);
      }
      return undefined;
    }
    const [size, read] = numberReaders[type] ?? [];
    if (!size || !read) throw damaged();
    return read(await this.#take(size));
  }

  async #name(): Promise<string> {
    return (await this.#take(await this.#length(limits.nameLength))).toString('utf8');
  }

  async #length(maximum: number): Promise<number> {
    const value = (await this.#take(8)).readBigUInt64LE();
    if (value > BigInt(maximum)) throw damaged();
    return Number(value);
  }

  #skip(length: number): void {
    this.#position += length;
    if (this.#position > Math.min(this.#size, limits.headerSize)) throw damaged();
  }

  async #take(length: number): Promise<Buffer> {
    const start = this.#position;
    this.#skip(length);
    let offset = start - this.#windowStart;
    if (offset < 0 || offset + length > this.#window.length) {
      const wanted = Math.max(length, 1024 ** 2);
      const { buffer, bytesRead } = await this.#file.read(Buffer.alloc(wanted), 0, wanted, start);
      if (bytesRead < length) throw damaged();
      this.#window = buffer.subarray(0, bytesRead);
      this.#windowStart = start;
      offset = 0;
    }
    return this.#window.subarray(offset, offset + length);
  }
}
