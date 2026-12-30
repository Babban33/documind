import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';

/** Creates a folder that is removed after the current test. */
export function temporaryFolder(): string {
  // Windows can give a short form of the path, which the application replaces with the full one.
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'documind-test-')));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));
  return folder;
}
