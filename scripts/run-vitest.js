// Windows editors may open the project as `d:\` instead of `D:\`. Vitest then loads itself twice and
// finds no tests, so start it from the real path.
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = realpathSync.native(resolve(import.meta.dirname, '..'));
const vitest = join(root, 'node_modules', 'vitest', 'vitest.mjs');
const { status } = spawnSync(process.execPath, [vitest, ...process.argv.slice(2)], {
  cwd: root,
  stdio: 'inherit',
});

process.exit(status ?? 1);
