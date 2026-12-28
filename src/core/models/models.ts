import { existsSync, statSync } from 'node:fs';
import { readdir, stat, statfs } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { and, asc, eq, ne } from 'drizzle-orm';
import type { Capacity, Hardware } from '../../shared/domain/hardware';
import type { AddModelsResult, ModelFacts, ModelItem, ModelKind } from '../../shared/domain/models';
import type { Settings } from '../../shared/domain/settings';
import { AppError } from '../../shared/errors';
import { type ContentStore, hashFile } from '../db/content-store';
import type { Database } from '../db/database';
import { models } from '../db/schema';
import { toFileError } from '../library/file-check';
import { whileLocked } from '../move-file';
import { memoryLimit, planModel } from './memory-plan';

export type Model = typeof models.$inferSelect;

interface ModelsOptions {
  db: Database;
  /** Holds the copies that DocuMind makes. */
  store: ContentStore;
  /** Checks and describes a file in the AI process. */
  inspect: (path: string) => Promise<ModelFacts>;
  detectHardware: () => Promise<Hardware>;
  settings: () => Settings;
  /** Memory of the models that are loaded now, in bytes. */
  memoryInUse: () => { main: number; gpu: number };
  /** Called before a file is deleted, because a loaded model keeps its file open. */
  unload: (model: Model) => Promise<void>;
}

const maximumFolderDepth = 6;

/** Keeps track of the model files that the user added. Never downloads anything. */
export class Models {
  readonly #options: ModelsOptions;

  constructor(options: ModelsOptions) {
    this.#options = options;
  }

  async list(): Promise<ModelItem[]> {
    const hardware = withoutModels(
      await this.#options.detectHardware(),
      this.#options.memoryInUse(),
    );
    const { modelMemoryLimitGb, device } = this.#options.settings();
    const rows = this.#options.db.select().from(models).orderBy(asc(models.name)).all();
    return rows.map((model) => {
      const { needs, architecture, license, contextLength } = model.metadata;
      // The smallest context decides whether a model can be used at all.
      const limits = { modelMemoryLimitGb, device, contextSize: 1 };
      const plan = planModel({ kind: model.kind, needs, hardware, limits });
      return {
        id: model.id,
        kind: model.kind,
        name: model.name,
        size: model.size,
        managed: model.managed,
        isDefault: model.isDefault,
        architecture,
        license,
        contextLength,
        memory: plan.required,
        state: !isAvailable(model) ? 'missing' : plan.fits ? 'fits' : plan.reason,
      };
    });
  }

  /** The model that is used for a kind of work. Undefined if the user added none. */
  default(kind: ModelKind): Model | undefined {
    return this.#options.db
      .select()
      .from(models)
      .where(and(eq(models.kind, kind), eq(models.isDefault, true)))
      .get();
  }

  byHash(hash: string): Model | undefined {
    return this.#options.db.select().from(models).where(eq(models.hash, hash)).get();
  }

  /** Like `default`, but fails if there is no model or its file is no longer the same. */
  require(kind: ModelKind): Model {
    const model = this.default(kind);
    if (!model) throw new AppError('MODEL_NONE');
    if (!isAvailable(model)) throw new AppError('MODEL_MISSING');
    return model;
  }

  async add(paths: string[], copy: boolean): Promise<AddModelsResult> {
    const files = (await Promise.all(paths.map((path) => findModels(resolve(path))))).flat();
    const result: AddModelsResult = { added: [], rejected: [] };
    for (const path of files) {
      const name = basename(path, extname(path));
      try {
        await this.#addFile(path, name, copy);
        result.added.push(name);
      } catch (error) {
        const known = toFileError(error);
        if (!(known instanceof AppError)) throw error;
        result.rejected.push({ name, message: known.message });
      }
    }
    await this.#chooseMissingDefaults();
    return result;
  }

  setDefault(id: number): void {
    const { db } = this.#options;
    const { kind } = this.#get(id);
    db.transaction((tx) => {
      tx.update(models)
        .set({ isDefault: false })
        .where(and(eq(models.kind, kind), ne(models.id, id)))
        .run();
      tx.update(models).set({ isDefault: true }).where(eq(models.id, id)).run();
    });
  }

  async remove(id: number): Promise<void> {
    const model = this.#get(id);
    await this.#options.unload(model);
    this.#options.db.delete(models).where(eq(models.id, id)).run();
    // The user's own file is not ours to delete.
    if (model.managed) await this.#options.store.remove(model.hash);
    await this.#chooseMissingDefaults();
  }

  #get(id: number): Model {
    const model = this.#options.db.select().from(models).where(eq(models.id, id)).get();
    if (!model) throw new AppError('NOT_FOUND');
    return model;
  }

  async #addFile(source: string, name: string, copy: boolean): Promise<void> {
    const { db, store, inspect } = this.#options;
    const { size } = await stat(source);
    const metadata = await inspect(source).catch((error: unknown) => {
      // The file ended the AI process.
      const crashed = error instanceof AppError && error.code === 'UNAVAILABLE';
      throw crashed ? new AppError('MODEL_INVALID', { cause: error }) : error;
    });

    let path = source;
    let hash: string;
    if (copy) {
      const disk = await statfs(store.folder);
      if (disk.bavail * disk.bsize < size * 1.05) throw new AppError('DISK_FULL');
      ({ hash } = await store.add(source));
      path = store.pathOf(hash);
    } else {
      hash = await whileLocked(() => hashFile(source));
    }

    const existing = db.select().from(models).where(eq(models.hash, hash)).get();
    // Keep a copy that works, even if the user now adds the file from another place.
    if (existing?.managed && !copy && isAvailable(existing)) return;
    const values = { kind: metadata.kind, name, path, managed: copy, hash, size, metadata };
    db.transaction((tx) => {
      // Another file was at this path before.
      tx.delete(models)
        .where(and(eq(models.path, path), ne(models.hash, hash)))
        .run();
      if (existing) tx.update(models).set(values).where(eq(models.id, existing.id)).run();
      else tx.insert(models).values(values).run();
    });
  }

  /** Chooses a model for each kind that has none. */
  async #chooseMissingDefaults(): Promise<void> {
    const items = await this.list();
    const { memory } = await this.#options.detectHardware();
    const limit = memoryLimit(memory, this.#options.settings().modelMemoryLimitGb);
    for (const kind of new Set(items.map((item) => item.kind))) {
      const candidates = items
        .filter((item) => item.kind === kind && item.state !== 'missing')
        .sort((a, b) => b.memory - a.memory);
      if (items.some((item) => item.kind === kind && item.isDefault)) continue;
      // Larger models answer better, but on the test computer only those that need less than a
      // third of the memory answered at a comfortable speed.
      const choice = candidates.find((item) => item.memory < limit / 3) ?? candidates.at(-1);
      if (choice) this.setDefault(choice.id);
    }
  }
}

/** Loaded models make room for others, so their memory does not count as used. */
function withoutModels(hardware: Hardware, used: { main: number; gpu: number }): Hardware {
  const add = ({ total, free }: Capacity, amount: number) => ({
    total,
    free: Math.min(free + amount, total),
  });
  const { memory, gpu } = hardware;
  return {
    ...hardware,
    memory: add(memory, used.main),
    gpu: gpu && { ...gpu, memory: add(gpu.memory, used.gpu) },
  };
}

/** A different size shows that the file was replaced, without reading gigabytes. */
export function isAvailable({ path, size }: Model): boolean {
  return existsSync(path) && statSync(path).size === size;
}

async function findModels(path: string, depth = 0): Promise<string[]> {
  if (!(await stat(path)).isDirectory()) return [path];
  if (depth > maximumFolderDepth) return [];
  const entries = await readdir(path, { withFileTypes: true });
  const found = await Promise.all(
    entries.map(async (entry) => {
      const child = join(path, entry.name);
      if (entry.isDirectory()) return findModels(child, depth + 1);
      return entry.isFile() && extname(entry.name).toLowerCase() === '.gguf' ? [child] : [];
    }),
  );
  return found.flat();
}
