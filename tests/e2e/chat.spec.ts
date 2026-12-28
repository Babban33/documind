import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { buildPdf } from '../unit/node/pdf-builder';
import { choose, expect, launch, test as base } from './application';
import { findProblems } from './accessibility';

const test = base.extend<{ files: string }>({
  files: async ({ server }, use) => {
    const folder = await realpath(await mkdtemp(join(tmpdir(), 'documind-files-')));
    const page = (text: string) => ({ texts: [{ x: 50, y: 700, text }] });
    await writeFile(
      join(folder, 'rent.pdf'),
      buildPdf([page('Contents'), page('The monthly rent is 900 euros.')]),
    );
    await writeFile(
      join(folder, 'hostile.md'),
      `Holiday plans ![pixel](${server.url}pixel.png) <img src="${server.url}other.png">`,
    );
    await use(folder);
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  },
});

async function addDocuments(app: ElectronApplication, window: Page, folder: string) {
  await window.getByRole('button', { name: 'Library', exact: true }).click();
  await choose(app, [folder]);
  await window.getByRole('button', { name: 'Add folder' }).click();
  for (const name of ['rent.pdf', 'hostile.md']) {
    await expect(window.getByRole('row').filter({ hasText: name })).toContainText('Ready');
  }
}

async function ask(window: Page, question: string) {
  await window.getByLabel('Question').fill(question);
  await window.keyboard.press('Enter');
}

const lastAnswer = (window: Page) => window.getByRole('article', { name: 'Answer' }).last();

test('explains what is missing', async ({ window }) => {
  await window.getByRole('button', { name: 'Chat' }).click();
  await expect(window.getByRole('heading', { name: 'Add a language model first' })).toBeVisible();
  await window.getByRole('button', { name: 'Open the settings' }).click();
  await expect(window.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(window.getByRole('tab', { name: 'Models' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test.describe('with models', () => {
  test.use({ models: ['embedding', 'llm'] });

  test('asks, cites and keeps the conversation', async ({ app, window, files, userData }) => {
    await window.getByRole('button', { name: 'Chat' }).click();
    await expect(window.getByRole('heading', { name: 'Add documents first' })).toBeVisible();
    await addDocuments(app, window, files);
    await window.getByRole('button', { name: 'Chat' }).click();
    await ask(window, 'What is the monthly rent?');
    await expect(lastAnswer(window)).toContainText('The monthly rent is 900 euros.');
    await window.getByRole('button', { name: 'Show 1 source' }).click();
    const sources = window.getByRole('region', { name: 'Sources' });
    await expect(sources.locator('mark')).toHaveText('The monthly rent is 900 euros.');
    expect(await findProblems(window)).toEqual([]);

    await lastAnswer(window)
      .getByRole('button', { name: 'Source 1: rent.pdf, Page 2' })
      .first()
      .click();
    await expect(window.getByRole('heading', { level: 1, name: 'rent.pdf' })).toBeVisible();
    await expect(window.getByRole('img', { name: 'Page 2' })).toBeInViewport();
    await expect(window.getByTestId('highlight').first()).toBeInViewport();
    await window.getByRole('button', { name: 'Back' }).click();
    await expect(lastAnswer(window)).toContainText('900 euros');

    await ask(window, 'Something unknown');
    await expect(lastAnswer(window)).toContainText('do not contain enough information');
    await app.close();

    const again = await launch(userData, true);
    const restarted = await again.firstWindow();
    await restarted.getByRole('button', { name: 'Chat' }).click();
    await restarted.getByRole('button', { name: 'What is the monthly rent?', exact: true }).click();
    await expect(restarted.getByRole('article', { name: 'Answer' })).toHaveCount(2);
    await restarted.getByRole('button', { name: 'Show 1 source' }).click();
    await expect(restarted.getByRole('region', { name: 'Sources' }).locator('mark')).toHaveText(
      'The monthly rent is 900 euros.',
    );
    await again.close();
  });

  test('stops, answers again and limits the documents', async ({ app, window, files }) => {
    await addDocuments(app, window, files);
    await window.getByRole('button', { name: 'Chat' }).click();
    await ask(window, 'Tell me slowly about the monthly rent');
    await expect(lastAnswer(window)).toContainText('Word Word Word');
    // The answer continues while another page is open.
    await window.getByRole('button', { name: 'Library' }).click();
    await window.getByRole('button', { name: 'Chat' }).click();
    await window.getByRole('button', { name: /^Tell me slowly/ }).click();
    await window.getByRole('button', { name: 'Stop' }).click();
    await expect(lastAnswer(window)).toContainText('This answer was stopped.');
    await expect(lastAnswer(window)).toContainText('Word Word Word');
    await window.getByRole('button', { name: 'Answer again' }).click();
    await window.getByRole('button', { name: 'Stop' }).click();
    await expect(window.getByRole('article', { name: 'Answer' })).toHaveCount(1);

    await window.getByRole('button', { name: 'All documents' }).click();
    await window.getByRole('checkbox', { name: 'hostile.md' }).check();
    await window.getByRole('button', { name: 'Done' }).click();
    await expect(window.getByRole('button', { name: 'hostile.md' })).toBeVisible();
    await ask(window, 'What is the monthly rent?');
    await expect(lastAnswer(window)).toContainText('Holiday plans');

    await window.getByRole('button', { name: /^Actions for Tell me/ }).click();
    await window.getByRole('menuitem', { name: 'Rename' }).click();
    await window.getByLabel('Title').fill('Rent');
    await window.keyboard.press('Enter');
    await window.getByRole('button', { name: 'Actions for Rent' }).click();
    await window.getByRole('menuitem', { name: 'Delete' }).click();
    await window.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(window.getByRole('heading', { name: 'Ask about your documents' })).toBeVisible();
  });

  test('an answer cannot load anything', async ({ app, window, files, server }) => {
    await addDocuments(app, window, files);
    await window.getByRole('button', { name: 'Chat' }).click();
    await ask(window, 'What are the holiday plans?');
    await expect(lastAnswer(window)).toContainText('Holiday plans pixel');
    await expect(lastAnswer(window).locator('img')).toHaveCount(0);
    expect(server.connections()).toBe(0);
  });
});
