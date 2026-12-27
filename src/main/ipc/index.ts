import { describeError } from '@shared/errors';
import { DROP_CHANNEL, EVENT_CHANNEL, REQUEST_CHANNEL } from '@shared/ipc/bridge';
import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { z } from 'zod';
import { answer, dispatch, type Handle } from './dispatch';

/** Accepts requests only from the top frame of the main window while it shows the application. */
function isTrustedSender(event: IpcMainInvokeEvent, trusted: WebContents, appUrl: string): boolean {
  const frame = event.senderFrame;
  if (event.sender !== trusted || frame === null || frame !== trusted.mainFrame) return false;
  const [actual, expected] = [new URL(frame.url), new URL(appUrl)];
  return actual.protocol === expected.protocol && actual.host === expected.host;
}

export function registerIpc(
  contents: WebContents,
  appUrl: string,
  handle: Handle,
  importPaths: (paths: string[]) => Promise<unknown>,
  reportFailure: (method: string, error: unknown) => void,
): void {
  ipcMain.handle(REQUEST_CHANNEL, (event, method: unknown, input: unknown) =>
    isTrustedSender(event, contents, appUrl)
      ? dispatch(handle, method, input, reportFailure)
      : { ok: false, error: describeError('FORBIDDEN') },
  );
  ipcMain.handle(DROP_CHANNEL, (event, input: unknown) => {
    const paths = z.array(z.string().min(1)).min(1).safeParse(input);
    if (!isTrustedSender(event, contents, appUrl)) {
      return { ok: false, error: describeError('FORBIDDEN') };
    }
    if (!paths.success) return { ok: false, error: describeError('INVALID_REQUEST') };
    return answer(
      () => importPaths(paths.data),
      (error) => reportFailure('import.dropped', error),
    );
  });
  contents.once('destroyed', () => {
    ipcMain.removeHandler(REQUEST_CHANNEL);
    ipcMain.removeHandler(DROP_CHANNEL);
  });
}

export function sendEvent(contents: WebContents, name: string, payload: unknown): void {
  if (!contents.isDestroyed()) contents.send(EVENT_CHANNEL, name, payload);
}
