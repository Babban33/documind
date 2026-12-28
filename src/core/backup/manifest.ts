import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { z } from 'zod';
import { AppError } from '../../shared/errors';

export const databaseName = 'library.db';
export const manifestName = 'backup.json';
/** Name of the setting that describes the last backup. */
export const lastBackup = 'lastBackup';

const format = 1;
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const original = /^originals\/[0-9a-f]{2}\/[0-9a-f]{64}$/;
const language = /^languages\/[a-z_]{3,20}\.traineddata$/;

/** The paths are limited to known places, so that a changed backup cannot write anywhere else. */
const filePath = z
  .string()
  .refine((path) => path === databaseName || original.test(path) || language.test(path));

const manifestSchema = z.object({
  format: z.literal(format),
  createdAt: z.number().int(),
  documentCount: z.number().int().min(0),
  files: z.array(
    z
      .object({ path: filePath, size: z.number().int().min(0), hash })
      // Stored documents are named by their content.
      .refine((file) => !original.test(file.path) || basename(file.path) === file.hash),
  ),
  /** Stored documents that were damaged when the backup was made. */
  missing: z.array(hash),
});

/** Lists every file of a backup with its hash. It is written last. */
export type Manifest = z.infer<typeof manifestSchema>;
export type BackupFile = Manifest['files'][number];

export const createManifest = (content: Omit<Manifest, 'format'>): Manifest => ({
  format,
  ...content,
});

export async function readManifest(folder: string): Promise<Manifest> {
  const text = await readFile(join(folder, manifestName), 'utf8').catch((error: unknown) => {
    throw new AppError('BACKUP_INVALID', { cause: error });
  });
  let content: unknown;
  try {
    content = JSON.parse(text);
  } catch (error) {
    throw new AppError('BACKUP_DAMAGED', { cause: error });
  }
  const newer = z.object({ format: z.number().gt(format) }).safeParse(content);
  if (newer.success) throw new AppError('BACKUP_NEWER');
  const manifest = manifestSchema.safeParse(content);
  if (!manifest.success) throw new AppError('BACKUP_DAMAGED', { cause: manifest.error });
  return manifest.data;
}
