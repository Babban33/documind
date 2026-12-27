import { expect, test } from './application';

const appUrl = 'app://documind/index.html';

test('the interface has no Node or Electron access', async ({ window }) => {
  const types = await window.evaluate('[typeof require, typeof process, typeof module].join()');
  expect(types).toBe('undefined,undefined,undefined');
});

test('the content security policy blocks inline scripts and eval', async ({ window }) => {
  const result = await window.evaluate(`(() => {
    const script = document.createElement('script');
    script.textContent = 'window.injected = true';
    document.body.append(script);
    const image = document.createElement('div');
    image.innerHTML = '<img src="x" onerror="window.injected = true">';
    document.body.append(image);
    return new Promise((resolve) => setTimeout(() => resolve(String(window.injected)), 200));
  })()`);
  expect(result).toBe('undefined');

  const evaluated = await window.evaluate(`new Promise((resolve) => {
    document.addEventListener('securitypolicyviolation', (e) => resolve(e.effectiveDirective));
    const frame = document.createElement('iframe');
    frame.src = 'https://example.com/';
    document.body.append(frame);
    setTimeout(() => resolve('allowed'), 2000);
  })`);
  expect(evaluated).toBe('frame-src');
});

test('the interface cannot open pages or windows', async ({ app, window, server }) => {
  await window.evaluate(`window.open(${JSON.stringify(server.url)})`);
  await window.evaluate(`{ location.href = ${JSON.stringify(server.url)}; }`);
  await window.waitForTimeout(500);

  expect(window.url()).toBe(appUrl);
  expect(app.windows()).toHaveLength(1);
  expect(server.connections()).toBe(0);
});

test('the interface cannot use the network or device permissions', async ({ window, server }) => {
  const outcome = await window.evaluate(`(async () => {
    const image = new Image();
    image.src = ${JSON.stringify(server.url)};
    const attempt = (promise) => promise.then(() => 'allowed', () => 'blocked');
    return {
      fetch: await attempt(fetch(${JSON.stringify(server.url)})),
      image: await attempt(image.decode()),
      notifications: await Notification.requestPermission(),
    };
  })()`);

  expect(outcome).toEqual({ fetch: 'blocked', image: 'blocked', notifications: 'denied' });
  expect(server.connections()).toBe(0);
});

test('the main process cannot use the network', async ({ app, window, server }) => {
  await expect(window).toHaveTitle('DocuMind');
  // Prove that the server is reachable, so that zero connections means the application blocked them.
  expect(await (await fetch(server.url)).text()).toBe('reached');
  const before = server.connections();

  const outcomes = await app.evaluate(
    async ({ net: electronNet, session }, { url, port }) => {
      const load = (name: string) => process.getBuiltinModule(name) as never;
      const http: typeof import('node:http') = load('node:http');
      const net: typeof import('node:net') = load('node:net');
      const tls: typeof import('node:tls') = load('node:tls');
      const dgram: typeof import('node:dgram') = load('node:dgram');
      const dns: typeof import('node:dns') = load('node:dns');

      const attempt = (run: () => Promise<unknown>) =>
        Promise.race([
          Promise.resolve()
            .then(run)
            .then(
              () => 'allowed',
              () => 'blocked',
            ),
          new Promise((resolve) => setTimeout(() => resolve('no answer'), 3000)),
        ]);
      const emitter = (open: () => NodeJS.EventEmitter, success: string) => () =>
        new Promise((resolve, reject) => open().once(success, resolve).once('error', reject));

      return {
        fetch: await attempt(() => fetch(url)),
        http: await attempt(emitter(() => http.get(url), 'response')),
        socket: await attempt(emitter(() => net.connect(port, '127.0.0.1'), 'connect')),
        tls: await attempt(emitter(() => tls.connect(port, '127.0.0.1'), 'connect')),
        udp: await attempt(
          () =>
            new Promise((resolve, reject) =>
              dgram
                .createSocket('udp4')
                .send('x', port, '127.0.0.1', (error) => (error ? reject(error) : resolve(null))),
            ),
        ),
        dns: await attempt(() => dns.promises.lookup('example.com')),
        electronFetch: await attempt(() => electronNet.fetch(url)),
        sessionFetch: await attempt(() => session.defaultSession.fetch(url)),
        otherSessionFetch: await attempt(() => session.fromPartition('other').fetch(url)),
      };
    },
    { url: server.url, port: server.port },
  );

  expect(outcomes).toEqual(
    Object.fromEntries(Object.keys(outcomes).map((name) => [name, 'blocked'])),
  );
  expect(server.connections()).toBe(before);
});
