import { join } from 'node:path';
import { APP_NAME } from '@shared/app-info';
import { app, BrowserWindow, Menu, session } from 'electron';
import { blockNetworkAccess } from '../node-shared/network-guard';
import { registerIpc } from './ipc';
import { APP_URL, registerAppScheme, serveApp } from './security/app-protocol';
import { disableBackgroundTraffic, restrictNavigation, restrictSession } from './security/policy';

const devServerUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];

/** Logs the kind of request only. An address could reveal what the user is working on. */
function reportBlocked(kind: string): void {
  console.warn(`Blocked a network request (${kind})`);
}

function createMainWindow(): void {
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

  registerIpc(window.webContents, devServerUrl ?? APP_URL, {
    'app.info': () => ({ version: app.getVersion(), platform: process.platform }),
  });

  window.once('ready-to-show', () => window.show());
  window.loadURL(devServerUrl ?? APP_URL).catch((error: unknown) => {
    console.error('The main window failed to load', error);
    app.exit(1);
  });
}

function start(): void {
  // The default menu contains links to websites. Keep it only for its developer tools.
  if (!devServerUrl) Menu.setApplicationMenu(null);
  restrictSession(session.defaultSession, reportBlocked, devServerUrl);
  serveApp(session.defaultSession, join(import.meta.dirname, '../renderer'));
  createMainWindow();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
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
  void app.whenReady().then(start);
}
