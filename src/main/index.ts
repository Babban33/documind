import { join } from 'node:path';
import { APP_NAME } from '@shared/app-info';
import { supportedExtensions } from '@shared/domain/documents';
import { AppError, describeError } from '@shared/errors';
import type { Method, ParsedInput } from '@shared/ipc/contract';
import { app, BrowserWindow, dialog, Menu, nativeTheme, session, shell } from 'electron';
import { createLogger, type Logger } from '../node-shared/logger';
import { blockNetworkAccess } from '../node-shared/network-guard';
import { isNetworkBlocked } from '../node-shared/network-probe';
import type { CoreMethod, HostMethod, HostService } from '../node-shared/services';
import { registerIpc, sendEvent } from './ipc';
import { Restorer } from './processes/restorer';
import { Supervisor } from './processes/supervisor';
import { APP_URL, registerAppScheme, serveApp } from './security/app-protocol';
import { disableBackgroundTraffic, restrictNavigation, restrictSession } from './security/policy';

const devServerUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];

type HostHandlers = { [M in HostMethod]: (input: ParsedInput<M>) => unknown };

function createMainWindow(supervisor: Supervisor, restorer: Restorer, log: Logger): BrowserWindow {
  const window = new BrowserWindow({
    title: APP_NAME,
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  const importPaths = (paths: string[]) => supervisor.core.call('importPaths', { paths });
  const hostHandlers: HostHandlers = {
    'app.info': () => ({ version: app.getVersion(), platform: process.platform }),
    'app.memory': () =>
      app.getAppMetrics().reduce((sum, { memory }) => sum + memory.workingSetSize * 1024, 0),
    'backup.create': async () => {
      const { canceled, filePaths } = await dialog.showOpenDialog(window, {
        properties: ['openDirectory', 'createDirectory'],
      });
      const [folder] = filePaths;
      if (!canceled && folder) await supervisor.core.call('createBackup', { folder });
    },
    'restore.choose': () => restorer.choose(),
    'restore.start': async () => {
      if (await restorer.restore()) window.webContents.reload();
    },
    'restore.goBack': async () => {
      if (await restorer.goBack()) window.webContents.reload();
    },
    'restore.cancel': () => restorer.cancel(),
    'import.chooseFiles': async () => {
      const { canceled, filePaths } = await dialog.showOpenDialog(window, {
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: 'Documents', extensions: supportedExtensions },
          { name: 'All files', extensions: ['*'] },
        ],
      });
      return canceled ? null : importPaths(filePaths);
    },
    'import.chooseFolder': async () => {
      const { canceled, filePaths } = await dialog.showOpenDialog(window, {
        properties: ['openDirectory'],
      });
      return canceled ? null : importPaths(filePaths);
    },
    'languages.choose': async () => {
      const { canceled, filePaths } = await dialog.showOpenDialog(window, {
        properties: ['openFile'],
        filters: [{ name: 'Language files', extensions: ['traineddata', 'gz'] }],
      });
      const [path] = filePaths;
      if (!canceled && path) await supervisor.core.call('addLanguage', { path });
    },
    'models.choose': async ({ from, copy }) => {
      const { canceled, filePaths } = await dialog.showOpenDialog(window, {
        properties: from === 'file' ? ['openFile', 'multiSelections'] : ['openDirectory'],
        filters: from === 'file' ? [{ name: 'GGUF models', extensions: ['gguf'] }] : [],
      });
      return canceled ? null : supervisor.core.call('addModels', { paths: filePaths, copy });
    },
    'viewer.openExternally': async (version) => {
      const problem = await shell.openPath(await supervisor.core.call('exportCopy', version));
      if (problem) throw new AppError('OPEN_FAILED');
    },
  };
  const isHostMethod = (method: Method): method is HostMethod =>
    Object.hasOwn(hostHandlers, method);

  registerIpc(
    window.webContents,
    devServerUrl ?? APP_URL,
    (method, input) =>
      isHostMethod(method)
        ? hostHandlers[method](input as never)
        : supervisor.core.call(method satisfies CoreMethod, input as never),
    importPaths,
    (method, error) => log.error('request-failed', error, { method }),
  );

  window.once('ready-to-show', () => window.show());
  window.loadURL(devServerUrl ?? APP_URL).catch((error: NodeJS.ErrnoException) => {
    // The page tried to go somewhere else while it was loading, which `restrictNavigation` stops.
    if (error.code === 'ERR_ABORTED') return;
    log.error('window-failed', error);
    app.exit(1);
  });
  return window;
}

/** Offers to restore a backup, because the interface needs a library that can be opened. */
async function offerRestore(window: BrowserWindow, restorer: Restorer): Promise<void> {
  const title = 'DocuMind cannot open your library';
  const ask = async (message: string, detail: string, cancel: string, action: string) => {
    const buttons = [cancel, action];
    const options = { message, detail, buttons, defaultId: 0, cancelId: 0, noLink: true };
    return (await dialog.showMessageBox(window, { type: 'error', title, ...options })).response > 0;
  };
  for (;;) {
    const wantsRestore = await ask(
      title,
      'Your files were not changed. Close DocuMind and start it again. If the problem continues, restore a backup.',
      'Close DocuMind',
      'Restore a backup',
    );
    if (!wantsRestore) return app.exit(1);
    try {
      const backup = await restorer.choose();
      if (!backup) continue;
      const date = new Date(backup.createdAt).toLocaleString();
      const isSure = await ask(
        'Restore this backup?',
        `It is from ${date} and contains ${backup.documentCount} documents. DocuMind keeps the damaged library next to it.`,
        'Cancel',
        'Restore',
      );
      if (!isSure || !(await restorer.restore())) continue;
      window.webContents.reload();
      return;
    } catch (error) {
      const { message, action = '' } = describeError(
        error instanceof AppError ? error.code : 'INTERNAL',
      );
      dialog.showErrorBox(message, action);
    }
  }
}

function start(log: Logger, reportBlocked: (kind: string) => void): void {
  // The default menu contains links to websites. Keep it only for its developer tools.
  if (!devServerUrl) Menu.setApplicationMenu(null);
  restrictSession(session.defaultSession, reportBlocked, devServerUrl);
  serveApp(session.defaultSession, join(import.meta.dirname, '../renderer'));

  const config = {
    dataFolder: join(app.getPath('userData'), 'library'),
    logsFolder: app.getPath('logs'),
    resourcesFolder: app.getAppPath(),
  };
  const supervisor = new Supervisor({
    config,
    log,
    handlers: {
      isNetworkBlocked: () => isNetworkBlocked(),
      setAppearance: ({ theme, zoom }: HostService['setAppearance']['input']) => {
        nativeTheme.themeSource = theme;
        if (!window.isDestroyed()) window.webContents.setZoomFactor(zoom / 100);
      },
      sendEvent: ({ name, payload }: HostService['sendEvent']['input']) => {
        sendEvent(window.webContents, name, payload);
      },
    },
    onGiveUp: () => void offerRestore(window, restorer),
  });
  const restorer = new Restorer({
    config,
    log,
    chooseFolder: async () => {
      const chosen = await dialog.showOpenDialog(window, { properties: ['openDirectory'] });
      return chosen.canceled ? undefined : chosen.filePaths[0];
    },
    onProgress: (value) => {
      if (window.isDestroyed()) return;
      window.setProgressBar(value ?? -1);
      if (value !== null) sendEvent(window.webContents, 'restore.progress', { value });
    },
    restart: () => supervisor.restart(),
  });
  restorer.clean().catch((error: unknown) => log.error('cleaning-failed', error));
  supervisor.start();
  const window = createMainWindow(supervisor, restorer, log);

  let stopped = false;
  app.on('before-quit', (event) => {
    if (stopped) return;
    event.preventDefault();
    void supervisor.stop().then(() => {
      stopped = true;
      app.quit();
    });
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppLogsPath(join(app.getPath('userData'), 'logs'));
  const log = createLogger(app.getPath('logs'), 'main');
  // Record the kind of request only. An address could reveal what the user is working on.
  const reportBlocked = (kind: string) => log.info('network-blocked', { kind });

  blockNetworkAccess(reportBlocked);
  disableBackgroundTraffic(devServerUrl);
  registerAppScheme();
  restrictNavigation();

  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows();
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(() => start(log, reportBlocked));
}
