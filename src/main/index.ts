import { join } from 'node:path';
import { APP_NAME } from '@shared/app-info';
import { supportedExtensions } from '@shared/domain/documents';
import { AppError } from '@shared/errors';
import type { Method, ParsedInput } from '@shared/ipc/contract';
import { app, BrowserWindow, dialog, Menu, nativeTheme, session, shell } from 'electron';
import { createLogger, type Logger } from '../node-shared/logger';
import { blockNetworkAccess } from '../node-shared/network-guard';
import { isNetworkBlocked } from '../node-shared/network-probe';
import type { CoreMethod, HostMethod, HostService } from '../node-shared/services';
import { registerIpc, sendEvent } from './ipc';
import { Supervisor } from './processes/supervisor';
import { APP_URL, registerAppScheme, serveApp } from './security/app-protocol';
import { disableBackgroundTraffic, restrictNavigation, restrictSession } from './security/policy';

const devServerUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];

type HostHandlers = { [M in HostMethod]: (input: ParsedInput<M>) => unknown };

function createMainWindow(supervisor: Supervisor, log: Logger): BrowserWindow {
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

function start(log: Logger, reportBlocked: (kind: string) => void): void {
  // The default menu contains links to websites. Keep it only for its developer tools.
  if (!devServerUrl) Menu.setApplicationMenu(null);
  restrictSession(session.defaultSession, reportBlocked, devServerUrl);
  serveApp(session.defaultSession, join(import.meta.dirname, '../renderer'));

  const supervisor = new Supervisor({
    config: {
      dataFolder: join(app.getPath('userData'), 'library'),
      logsFolder: app.getPath('logs'),
      resourcesFolder: app.getAppPath(),
    },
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
    onGiveUp: () => {
      dialog.showErrorBox(
        'DocuMind cannot open your library',
        'Your files were not changed. Restart DocuMind. If the problem continues, restore a backup.',
      );
      app.exit(1);
    },
  });
  supervisor.start();
  const window = createMainWindow(supervisor, log);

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
