import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Conversation } from '../../src/shared/domain/chat';
import type { ModelItem } from '../../src/shared/domain/models';
import type { SearchResponse } from '../../src/shared/domain/search';
import { launch } from '../e2e/application';
import { executable, start } from './application';
import { useDocuments } from './checks';

const models = ['Qwen3.5-2B-Q4_K_M.gguf', 'nomic-embed-text-v1.5.Q8_0.gguf'].map((name) =>
  resolve(import.meta.dirname, '../../models', name),
);

test('the packaged application searches by meaning, answers and draws a chart', async () => {
  test.skip(!models.every((path) => existsSync(path)), 'The models are not on this computer');
  test.setTimeout(600_000);
  const userData = await mkdtemp(join(tmpdir(), 'documind-packaged-data-'));

  // A test cannot use the file dialog of the packaged application, so the build adds the models.
  const build = await launch(userData);
  await build.evaluate(({ dialog }, filePaths) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths });
  }, models);
  const added = await (
    await build.firstWindow()
  ).evaluate(`documind.request('models.choose', { from: 'file', copy: false })`);
  expect(added).toMatchObject({ value: { added: { length: 2 }, rejected: [] } });
  await build.close();

  const app = await start(executable, [`--user-data-dir=${userData}`]);
  expect(await app.request<ModelItem[]>('models.list')).toHaveLength(2);
  await useDocuments(app);

  const search = async () => {
    const { results } = await app.request<SearchResponse>('search.run', {
      query: 'a building that guides ships',
      filter: {},
      limit: 3,
      mode: 'semantic',
    });
    return results[0]?.documentName;
  };
  await expect.poll(search).toBe('notes.md');

  const ask = async (text: string) => {
    const { conversationId } = await app.request<{ conversationId: number }>('chat.ask', {
      text,
      scope: { folderIds: [], documentIds: [] },
    });
    const read = async () =>
      (await app.request<Conversation>('chat.get', { conversationId })).messages[1];
    await expect
      .poll(async () => (await read())?.status, { timeout: 240_000, intervals: [1000] })
      .toBe('complete');
    return read();
  };
  const answer = await ask('How much does one telescope cost?');
  expect(answer?.text).toMatch(/1[.,]?310/);
  expect(answer?.citations.map(({ documentName }) => documentName)).toEqual(['invoice.pdf']);
  const chart = await ask('Show the amount of each product in the orders as a bar chart.');
  expect(JSON.stringify(chart?.attachments)).toContain('saxophone');

  await app.close();
  await rm(userData, { recursive: true, force: true, maxRetries: 5 });
});
