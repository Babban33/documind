import { describeError } from '@shared/errors';
import { EVENT_CHANNEL, REQUEST_CHANNEL } from '@shared/ipc/bridge';
import type { AppEvents, EventName } from '@shared/ipc/contract';
import { ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { dispatch, type Handlers } from './dispatch';

/** Accepts requests only from the top frame of the main window while it shows the application. */
function isTrustedSender(event: IpcMainInvokeEvent, trusted: WebContents, origin: string): boolean {
  const frame = event.senderFrame;
  return (
    event.sender === trusted &&
    frame !== null &&
    frame === trusted.mainFrame &&
    new URL(frame.url).origin === new URL(origin).origin &&
    new URL(frame.url).host === new URL(origin).host
  );
}

export function registerIpc(contents: WebContents, appUrl: string, handlers: Handlers): void {
  ipcMain.handle(REQUEST_CHANNEL, (event, method: unknown, input: unknown) => {
    if (!isTrustedSender(event, contents, appUrl)) {
      return { ok: false, error: describeError('FORBIDDEN') };
    }
    return dispatch(handlers, method, input, (name, error) => {
      // The error type and code help to find the cause. Messages could contain document content.
      const { name: type, code } = error as { name?: string; code?: string };
      console.error(`Request ${name} failed: ${type ?? 'unknown'} ${code ?? ''}`.trim());
    });
  });
  contents.once('destroyed', () => ipcMain.removeHandler(REQUEST_CHANNEL));
}

export function sendEvent<E extends EventName>(
  contents: WebContents,
  name: E,
  payload: AppEvents[E],
): void {
  if (!contents.isDestroyed()) contents.send(EVENT_CHANNEL, name, payload);
}
