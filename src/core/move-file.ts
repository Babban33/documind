import { rename } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

const locked = new Set(['EPERM', 'EACCES', 'EBUSY']);
const attempts = 10;

/**
 * Repeats an action on a file that another program holds. On Windows a virus scanner can hold a
 * new file for a moment, and it cannot be opened, changed or renamed until the scanner is done.
 */
export async function whileLocked<Result>(
  action: () => Promise<Result>,
  pauseMs = 100,
): Promise<Result> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await action();
    } catch (error) {
      const { code = '' } = error as NodeJS.ErrnoException;
      if (attempt === attempts || !locked.has(code)) throw error;
      await wait(attempt * pauseMs);
    }
  }
}

/** Renames a file that was just written. */
export async function moveFile(
  source: string,
  target: string,
  { move = rename, pauseMs = 100 } = {},
): Promise<void> {
  await whileLocked(() => move(source, target), pauseMs);
}
