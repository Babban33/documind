import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  _electron as electron,
  expect,
  test as base,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import type { ModelKind } from '../../src/shared/domain/models';
import { folder as fakeAi } from './fake-ai/build';

interface Fixtures {
  /** Kinds of models that the application has. They are not real and answer at once. */
  models: ModelKind[];
  /** The folder that holds everything the application stores. */
  userData: string;
  app: ElectronApplication;
  window: Page;
  /** A real local server that counts the connections it receives. */
  server: { url: string; port: number; connections: () => number };
}

export const launch = (userData: string, hasFakeAi = false) =>
  electron.launch({
    args: [
      '-r',
      join(import.meta.dirname, 'preload.cjs'),
      ...(hasFakeAi ? ['-r', join(fakeAi, 'hook.cjs')] : []),
      '.',
      `--user-data-dir=${userData}`,
    ],
    // Playwright otherwise replaces the theme that the application sets.
    colorScheme: null,
  });

/** Answers the system's file dialog, which a test cannot click. */
export const choose = (app: ElectronApplication, filePaths: string[]) =>
  app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = () =>
      Promise.resolve({ canceled: paths.length === 0, filePaths: paths });
  }, filePaths);

async function addModels(app: ElectronApplication, kinds: ModelKind[]): Promise<void> {
  const folder = await mkdtemp(join(tmpdir(), 'documind-models-'));
  for (const kind of kinds) await writeFile(join(folder, `${kind}.gguf`), kind);
  await choose(app, [folder]);
  const window = await app.firstWindow();
  const added = await window.evaluate(
    `documind.request('models.choose', { from: 'folder', copy: true })`,
  );
  expect(added).toMatchObject({ value: { added: [...kinds].sort(), rejected: [] } });
  await rm(folder, { recursive: true, force: true, maxRetries: 5 });
}

export const test = base.extend<Fixtures>({
  models: [[], { option: true }],
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
  userData: async ({}, use) => {
    const userData = await mkdtemp(join(tmpdir(), 'documind-e2e-'));
    await use(userData);
    await rm(userData, { recursive: true, force: true, maxRetries: 5 });
  },
  app: async ({ userData, models }, use) => {
    const app = await launch(userData, models.length > 0);
    try {
      if (models.length > 0) await addModels(app, models);
      await use(app);
    } finally {
      await app.close();
    }
  },
  window: async ({ app }, use) => use(await app.firstWindow()),
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
  server: async ({}, use) => {
    let connections = 0;
    const server = createServer((_request, response) => response.end('reached'));
    server.on('connection', () => (connections += 1));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    await use({ port, url: `http://127.0.0.1:${port}/`, connections: () => connections });
    server.closeAllConnections();
    server.close();
  },
});

export { expect };
