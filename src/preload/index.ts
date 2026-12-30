import { DROP_CHANNEL, EVENT_CHANNEL, REQUEST_CHANNEL, type Bridge } from '@shared/ipc/bridge';
import type { Result } from '@shared/ipc/contract';
import { contextBridge, ipcRenderer, type IpcRendererEvent, webUtils } from 'electron';

const bridge: Bridge = {
  request: (method, input) =>
    ipcRenderer.invoke(REQUEST_CHANNEL, method, input) as Promise<Result<unknown>>,
  importDropped: (files) => {
    // A file that a script created has no path.
    const paths = files.map((file) => webUtils.getPathForFile(file)).filter(Boolean);
    return ipcRenderer.invoke(DROP_CHANNEL, paths) as Promise<Result<unknown>>;
  },
  onEvent: (listener) => {
    // Do not pass the Electron event on, because it exposes `ipcRenderer`.
    const forward = (_event: IpcRendererEvent, name: string, payload: unknown) =>
      listener(name, payload);
    ipcRenderer.on(EVENT_CHANNEL, forward);
    return () => ipcRenderer.off(EVENT_CHANNEL, forward);
  },
};

contextBridge.exposeInMainWorld('documind', bridge);
