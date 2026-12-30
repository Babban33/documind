import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  globalSetup: './tests/e2e/fake-ai/build.ts',
  timeout: 60_000,
  // Reading documents has a low priority, so it can take a while on a busy computer.
  expect: { timeout: 15_000 },
  // Each test starts a full desktop application with its own data, so limit how many run together.
  fullyParallel: true,
  workers: 3,
  forbidOnly: Boolean(process.env['CI']),
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { trace: 'retain-on-failure' },
});
