import { resolve } from 'node:path';
import { build } from 'vite';

export const folder = resolve(import.meta.dirname, '../../../node_modules/.cache/fake-ai');

/** Playwright calls this once before all tests. */
export default async function buildFakeAi(): Promise<void> {
  await build({
    configFile: false,
    logLevel: 'error',
    build: {
      ssr: true,
      outDir: folder,
      emptyOutDir: true,
      rollupOptions: {
        input: {
          hook: resolve(import.meta.dirname, 'hook.ts'),
          process: resolve(import.meta.dirname, 'process.ts'),
        },
        external: ['electron'],
        output: { format: 'cjs', entryFileNames: '[name].cjs', chunkFileNames: '[name].cjs' },
      },
    },
  });
}
