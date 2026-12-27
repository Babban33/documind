type Value = string | number | boolean | string[];

const uint32 = (value: number) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value);
  return bytes;
};
export const uint64 = (value: number | bigint) => {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(BigInt(value));
  return bytes;
};
export const ggufText = (value: string) =>
  Buffer.concat([uint64(Buffer.byteLength(value)), Buffer.from(value)]);

function encode(value: Value): Buffer {
  if (typeof value === 'string') return Buffer.concat([uint32(8), ggufText(value)]);
  if (typeof value === 'number') return Buffer.concat([uint32(4), uint32(value)]);
  if (typeof value === 'boolean') return Buffer.concat([uint32(7), Buffer.from([value ? 1 : 0])]);
  return Buffer.concat([uint32(9), uint32(8), uint64(value.length), ...value.map(ggufText)]);
}

interface GgufOptions {
  metadata?: Record<string, Value>;
  /** Replaces the encoded metadata, for damaged files. */
  rawEntry?: Buffer;
  tensorCount?: number | bigint;
  entryCount?: number | bigint;
  offset?: number;
  version?: number;
  weights?: number;
}

/** Writes a model file with one small tensor. */
export function buildGguf(options: GgufOptions = {}): Buffer {
  const { metadata = { 'general.architecture': 'llama' }, rawEntry, version = 3 } = options;
  const entries = rawEntry
    ? [rawEntry]
    : Object.entries(metadata).map(([key, value]) => Buffer.concat([ggufText(key), encode(value)]));
  const header = Buffer.concat([
    Buffer.from('GGUF'),
    uint32(version),
    uint64(options.tensorCount ?? 1),
    uint64(options.entryCount ?? entries.length),
    ...entries,
    // One row of numbers with 32 bits each.
    ggufText('token_embd.weight'),
    uint32(1),
    uint64(16),
    uint32(0),
    uint64(options.offset ?? 0),
  ]);
  const padding = Buffer.alloc((32 - (header.length % 32)) % 32);
  return Buffer.concat([header, padding, Buffer.alloc(options.weights ?? 64)]);
}
