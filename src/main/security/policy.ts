import { app, type Session } from 'electron';

const localSchemes = new Set(['app:', 'blob:', 'data:', 'devtools:']);

/** Allows application resources and, during development only, the local development server. */
export function isAllowedRequest(requestUrl: string, devServerUrl?: string): boolean {
  const url = new URL(requestUrl);
  if (localSchemes.has(url.protocol)) return true;
  return devServerUrl !== undefined && url.host === new URL(devServerUrl).host;
}

/** Turns off Chromium's own network features. Must run before the application is ready. */
export function disableBackgroundTraffic(devServerUrl?: string): void {
  app.commandLine.appendSwitch('disable-background-networking');
  app.commandLine.appendSwitch('disable-component-update');
  app.commandLine.appendSwitch('disable-domain-reliability');
  app.commandLine.appendSwitch('no-pings');
  // Refuse every host name, so that nothing in Chromium can find a remote server.
  const exception = devServerUrl ? `, EXCLUDE ${new URL(devServerUrl).hostname}` : '';
  app.commandLine.appendSwitch('host-resolver-rules', `MAP * ~NOTFOUND${exception}`);
}

export function restrictSession(
  session: Session,
  onBlocked: (kind: string) => void,
  devServerUrl?: string,
): void {
  session.setSpellCheckerEnabled(false);
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  session.setDevicePermissionHandler(() => false);
  session.on('will-download', (event) => event.preventDefault());
  session.webRequest.onBeforeRequest(({ url, resourceType }, callback) => {
    const allowed = isAllowedRequest(url, devServerUrl);
    if (!allowed) onBlocked(resourceType);
    callback({ cancel: !allowed });
  });
}

/** Keeps every page on the application's own content. */
export function restrictNavigation(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event) => event.preventDefault());
    contents.on('will-frame-navigate', (event) => event.preventDefault());
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });
}
