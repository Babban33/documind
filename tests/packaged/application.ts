import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { chromium, expect, type Page, test } from '@playwright/test';

export interface PackagedApp {
  window: Page;
  request: <Value>(method: string, input?: unknown) => Promise<Value>;
  /** Imports files as if the user had dropped them on the window. */
  drop: (paths: string[]) => Promise<void>;
  close: () => Promise<void>;
}

/** The application as it is before it becomes a part of an installer. */
export const executable = resolve(
  import.meta.dirname,
  '../../release',
  process.platform === 'win32' ? 'win-unpacked/DocuMind.exe' : 'linux-unpacked/documind',
);

const running = new Set<ChildProcess>();

/** Ends what a failed test left behind. */
test.afterEach(() => running.forEach((child) => child.kill()));

/**
 * Starts the application as users receive it. Its fuses refuse Node's debugger, which Playwright's
 * own support for Electron needs, so this connects to the window only, like to a browser.
 */
export async function start(executable: string, args: string[] = []): Promise<PackagedApp> {
  const child = spawn(executable, [...args, '--remote-debugging-port=0'], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  running.add(child);
  const exited = once(child, 'exit').then(() => running.delete(child));
  const { promise: address, resolve: found, reject } = Promise.withResolvers<string>();
  const output: string[] = [];
  createInterface({ input: child.stderr }).on('line', (line) => {
    output.push(line);
    const url = /DevTools listening on (ws:\S+)/.exec(line)?.[1];
    if (url) found(url);
  });
  child.on('error', reject);
  void exited.then(() => reject(new Error(`The application ended:\n${output.join('\n')}`)));

  try {
    const browser = await chromium.connectOverCDP(await address);
    const [context] = browser.contexts();
    if (!context) throw new Error('The application has no window');
    const window = context.pages()[0] ?? (await context.waitForEvent('page'));
    await expect(window).toHaveTitle('DocuMind');

    const request = async <Value>(method: string, input: unknown = {}) => {
      const result = await window.evaluate<{ ok: boolean; value: Value }>(
        `documind.request(${JSON.stringify(method)}, ${JSON.stringify(input)})`,
      );
      expect(result, method).toMatchObject({ ok: true });
      return result.value;
    };
    const drop = async (files: string[]) => {
      const session = await context.newCDPSession(window);
      const { result } = await session.send('Runtime.evaluate', {
        expression: `globalThis.dropped = Object.assign(document.createElement('input'), { type: 'file', multiple: true })`,
      });
      await session.send('DOM.setFileInputFiles', { files, objectId: result.objectId ?? '' });
      expect(await window.evaluate('documind.importDropped([...dropped.files])')).toMatchObject({
        ok: true,
      });
    };
    const close = async () => {
      // Closing the window ends the application in the normal way, with all its processes.
      await window.evaluate('window.close()').catch(() => undefined);
      await exited;
    };
    return { window, request, drop, close };
  } catch (error) {
    child.kill();
    throw error;
  }
}
