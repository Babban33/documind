import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { chmod, mkdir, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { moveFile, whileLocked } from '../move-file';

export interface StoredContent {
  hash: string;
  size: number;
}

export async function hashFile(path: string, signal?: AbortSignal): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash, signal ? { signal } : {});
  return hash.digest('hex');
}

interface CopyOptions {
  signal?: AbortSignal | undefined;
  onBytes?: (bytes: number) => void;
}

/** Copies a file. The hash describes the copy, even if the source changes in the meantime. */
export async function copyFile(
  source: string,
  target: string,
  { signal, onBytes }: CopyOptions = {},
): Promise<StoredContent> {
  const hash = createHash('sha256');
  let size = 0;
  const measure = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      hash.update(chunk);
      size += chunk.length;
      onBytes?.(chunk.length);
      done(null, chunk);
    },
  });
  await pipeline(
    createReadStream(source),
    measure,
    createWriteStream(target),
    signal ? { signal } : {},
  );
  return { hash: hash.digest('hex'), size };
}

/** Keeps a read-only copy of each original file, named by its SHA-256 hash. */
export class ContentStore {
  readonly folder: string;
  readonly #incoming: string;
  #prepared: Promise<void> | undefined;

  constructor(folder: string) {
    this.folder = folder;
    this.#incoming = join(folder, 'incoming');
  }

  /** Creates the folders and removes files left by an interrupted import. */
  prepare(): Promise<void> {
    this.#prepared ??= this.#clean();
    return this.#prepared;
  }

  async #clean(): Promise<void> {
    await rm(this.#incoming, { recursive: true, force: true });
    await mkdir(this.#incoming, { recursive: true });
  }

  pathOf(hash: string): string {
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error('The content hash is not valid');
    return join(this.folder, hash.slice(0, 2), hash);
  }

  /** Copies a file into the store. */
  async add(source: string, signal?: AbortSignal): Promise<StoredContent> {
    // A file that arrives during the start must not be deleted with the leftovers.
    await this.prepare();
    const temporary = join(this.#incoming, randomUUID());
    try {
      const { hash, size } = await whileLocked(() => copyFile(source, temporary, { signal }));
      const target = this.pathOf(hash);
      if (!existsSync(target)) {
        await mkdir(join(this.folder, hash.slice(0, 2)), { recursive: true });
        await whileLocked(() => chmod(temporary, 0o444));
        await moveFile(temporary, target);
      }
      return { hash, size };
    } finally {
      await rm(temporary, { force: true, maxRetries: 5 });
    }
  }

  async remove(hash: string): Promise<void> {
    const path = this.pathOf(hash);
    // Windows refuses to delete read-only files.
    await chmod(path, 0o666).catch(() => undefined);
    await rm(path, { force: true, maxRetries: 5 });
  }

  async list(): Promise<string[]> {
    const names = await readdir(this.folder, { recursive: true });
    return names.map((name) => name.split(/[\\/]/).at(-1) ?? '').filter((n) => n.length === 64);
  }

  async size(): Promise<number> {
    const sizes = await Promise.all(
      (await this.list()).map(async (hash) => (await stat(this.pathOf(hash))).size),
    );
    return sizes.reduce((total, size) => total + size, 0);
  }
}
