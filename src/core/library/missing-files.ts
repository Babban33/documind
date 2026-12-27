import { and, asc, eq, gt, type SQL } from 'drizzle-orm';
import { realpath, stat } from 'node:fs/promises';
import type { Database } from '../db/database';
import { documents, folders, skippedFiles } from '../db/schema';

const documentsAtOnce = 200;

/** Whether nothing is there any more. Other failures, such as a missing right, do not count. */
export async function isGone(path: string): Promise<boolean> {
  try {
    await stat(path);
    return false;
  } catch (error) {
    return ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '');
  }
}

/** Also true for a file whose name now has other upper and lower case letters. */
export async function wasRenamed(path: string): Promise<boolean> {
  if (await isGone(path)) return true;
  const current = await realpath(path).catch(() => path);
  return current !== path && current.toLowerCase() === path.toLowerCase();
}

/** Notes which source files were deleted or are back again. */
export async function noteMissingDocuments(
  db: Database,
  where: SQL | undefined,
  signal: AbortSignal,
): Promise<void> {
  let last = 0;
  for (;;) {
    const batch = db
      .select({
        id: documents.id,
        path: documents.sourcePath,
        wasMissing: documents.sourceMissing,
      })
      .from(documents)
      .where(and(where, gt(documents.id, last)))
      .orderBy(asc(documents.id))
      .limit(documentsAtOnce)
      .all();
    if (batch.length === 0) return;
    last = batch.at(-1)?.id ?? last;
    const checked = await Promise.all(
      batch.map(async (document) => ({ ...document, isMissing: await isGone(document.path) })),
    );
    signal.throwIfAborted();
    db.transaction((tx) => {
      for (const { id, wasMissing, isMissing } of checked) {
        if (isMissing !== wasMissing) {
          tx.update(documents).set({ sourceMissing: isMissing }).where(eq(documents.id, id)).run();
        }
        // Another file with the same content can now take its place.
        if (isMissing) tx.delete(skippedFiles).where(eq(skippedFiles.sameAs, id)).run();
      }
    });
  }
}

/** Removes a folder that is empty here and no longer exists, and then the folders around it. */
export async function removeLostFolder(db: Database, folderId: number | null): Promise<void> {
  let next = folderId;
  while (next !== null) {
    const id: number = next;
    const folder = db.select().from(folders).where(eq(folders.id, id)).get();
    if (!folder || !(await isGone(folder.sourcePath))) return;
    const isUsed =
      db.select({ id: documents.id }).from(documents).where(eq(documents.folderId, id)).get() ??
      db.select({ id: folders.id }).from(folders).where(eq(folders.parentId, id)).get();
    if (isUsed) return;
    db.delete(folders).where(eq(folders.id, id)).run();
    next = folder.parentId;
  }
}
