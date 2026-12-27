import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  _electron as electron,
  test as base,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

interface Fixtures {
  /** The folder that holds everything the application stores. */
  userData: string;
  app: ElectronApplication;
  window: Page;
  /** A real local server that counts the connections it receives. */
  server: { url: string; port: number; connections: () => number };
}

export const launch = (userData: string) =>
  electron.launch({
    args: ['.', `--user-data-dir=${userData}`],
    // Playwright otherwise replaces the theme that the application sets.
    colorScheme: null,
  });

/** Answers the system's file dialog, which a test cannot click. */
export const choose = (app: ElectronApplication, filePaths: string[]) =>
  app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = () =>
      Promise.resolve({ canceled: paths.length === 0, filePaths: paths });
  }, filePaths);

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument
  userData: async ({}, use) => {
    const userData = await mkdtemp(join(tmpdir(), 'documind-e2e-'));
    await use(userData);
    await rm(userData, { recursive: true, force: true, maxRetries: 5 });
  },
  app: async ({ userData }, use) => {
    const app = await launch(userData);
    await use(app);
    await app.close();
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

export { expect } from '@playwright/test';
