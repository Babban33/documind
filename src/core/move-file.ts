import { rename } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

const locked = new Set(['EPERM', 'EACCES', 'EBUSY']);
const attempts = 10;

/**
 * Renames a file that was just written. On Windows a virus scanner can hold a new file for a
 * moment, and it cannot be renamed until the scanner is done.
 */
export async function moveFile(
  source: string,
  target: string,
  { move = rename, pauseMs = 100 } = {},
): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await move(source, target);
      return;
    } catch (error) {
      const { code = '' } = error as NodeJS.ErrnoException;
      if (attempt === attempts || !locked.has(code)) throw error;
      await wait(attempt * pauseMs);
    }
  }
}
