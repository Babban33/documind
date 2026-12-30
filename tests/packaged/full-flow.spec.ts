import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Conversation, ConversationItem } from '../../src/shared/domain/chat';
import type { ModelItem } from '../../src/shared/domain/models';
import type { SearchResponse } from '../../src/shared/domain/search';
import { launch } from '../e2e/application';
import { executable, type PackagedApp, start } from './application';
import { findDocuments, useDocuments } from './checks';

const models = ['Qwen3.5-2B-Q4_K_M.gguf', 'nomic-embed-text-v1.5.Q8_0.gguf'].map((name) =>
  resolve(import.meta.dirname, '../../models', name),
);

/** A computer without a graphics processor needs a while for an answer. */
const slow = { timeout: 300_000 };

/*
 * Everything that a person does with DocuMind, from the import to the restart. The scripts
 * `verify-offline-*` run this while they block the network and record every attempt to use it.
 */
test('the packaged application does all of its work on this computer', async () => {
  test.skip(!models.every((path) => existsSync(path)), 'The models are not on this computer');
  test.setTimeout(1_200_000);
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

  const search = async (from: PackagedApp) => {
    const { results } = await from.request<SearchResponse>('search.run', {
      query: 'a building that guides ships',
      filter: {},
      limit: 3,
      mode: 'semantic',
    });
    return results[0]?.documentName;
  };
  await expect.poll(() => search(app)).toBe('notes.md');

  const load = async (from: PackagedApp) => {
    const [conversation] = await from.request<ConversationItem[]>('chat.list');
    const conversationId = conversation?.id ?? 0;
    return (await from.request<Conversation>('chat.get', { conversationId })).messages;
  };
  const lastStatus = async (from: PackagedApp) => (await load(from)).at(-1)?.status;

  const { window } = app;
  const answer = window.getByRole('article', { name: 'Answer' }).last();
  const ask = async (question: string) => {
    await window.getByLabel('Question').fill(question);
    await window.keyboard.press('Enter');
  };
  await window.getByRole('button', { name: 'Chat', exact: true }).click();
  await ask('Show the amount of each product in the orders as a bar chart.');
  await expect(answer).toContainText('saxophone', slow);
  await expect(answer.locator('canvas, svg[role=img]').first()).toBeVisible();
  await ask('How much does one telescope cost?');
  await expect(answer).toContainText(/1[.,]?310/, slow);
  await answer.getByRole('button', { name: 'Source 1: invoice.pdf, Page 1' }).click(slow);
  await expect(window.getByText('One telescope costs 1310').first()).toBeVisible();
  // The source can be opened while the answer is still being written.
  await expect.poll(() => lastStatus(app), slow).toBe('complete');
  await app.close();

  const again = await start(executable, [`--user-data-dir=${userData}`]);
  await findDocuments(again);
  expect(await search(again)).toBe('notes.md');
  const messages = await load(again);
  expect(messages).toHaveLength(4);
  expect(messages[3]).toMatchObject({ status: 'complete' });
  expect(messages[3]?.text).toMatch(/1[.,]?310/);
  expect(messages[3]?.citations.map(({ documentName }) => documentName)).toEqual(['invoice.pdf']);
  await again.close();

  // The application did not even try. What it refuses by itself is in its logs.
  for (const name of ['main', 'core', 'parser', 'ai']) {
    expect(await readFile(join(userData, 'logs', `${name}.log`), 'utf8')).not.toContain(
      'network-blocked',
    );
  }
  await rm(userData, { recursive: true, force: true, maxRetries: 5 });
});
