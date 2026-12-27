import { join } from 'node:path';
import { APP_NAME } from '@shared/app-info';
import { app, BrowserWindow } from 'electron';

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

  window.once('ready-to-show', () => window.show());

  const devServerUrl = process.env['ELECTRON_RENDERER_URL'];
  const loading =
    !app.isPackaged && devServerUrl
      ? window.loadURL(devServerUrl)
      : window.loadFile(join(import.meta.dirname, '../renderer/index.html'));

  loading.catch((error: unknown) => {
    console.error('The main window failed to load', error);
    app.exit(1);
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows();
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(createMainWindow);
}
