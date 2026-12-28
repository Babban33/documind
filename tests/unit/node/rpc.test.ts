import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { expect, onTestFinished, test, vi } from 'vitest';
import {
  isCancellation,
  RpcPeer,
  type CallContext,
  type RpcPort,
} from '../../../src/node-shared/rpc';
import { AppError } from '../../../src/shared/errors';

type TestService = {
  double: { input: number; output: number };
  count: { input: number; output: string; event: number };
  sendLarge: { input: number; output: void; event: string };
  wait: { input: null; output: void };
  fail: { input: 'known' | 'unknown'; output: void };
};

function asElectronPort(port: MessagePort): RpcPort {
  return {
    postMessage: (message) => port.postMessage(message),
    on: (event: string, listener: (value: never) => void) =>
      event === 'message'
        ? port.on('message', (data: unknown) => listener({ data } as never))
        : port.on('close', listener as () => void),
    start: () => port.start(),
    close: () => port.close(),
  };
}

function connect() {
  const { port1, port2 } = new MessageChannel();
  const report = vi.fn();
  const aborted = vi.fn();
  const sent = vi.fn();
  const server = new RpcPeer(
    asElectronPort(port1),
    {
      double: (value: number) => value * 2,
      count: (limit: number, { emit }: CallContext) => {
        for (let i = 1; i <= limit; i += 1) void emit(i);
        return 'done';
      },
      sendLarge: async (count: number, { emit, signal }: CallContext) => {
        for (let i = 1; i <= count; i += 1) {
          sent();
          await emit('text');
          signal.throwIfAborted();
        }
      },
      wait: (_input: null, { signal }: CallContext) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            aborted();
            reject(signal.reason as Error);
          });
        }),
      fail: (kind: string) => {
        throw kind === 'known' ? new AppError('NOT_FOUND') : new Error('private details');
      },
    },
    report,
  );
  const client = new RpcPeer<TestService>(asElectronPort(port2), {}, vi.fn());
  onTestFinished(() => client.close());
  return { client, server, report, aborted, sent };
}

test('a sender waits for a receiver that is slower', async () => {
  const { client, sent } = connect();
  let received = 0;
  let mostOnTheirWay = 0;
  await client.call('sendLarge', 100, {
    onEvent: () => {
      // Handling a part takes a while, and blocks everything else.
      const end = performance.now() + 2;
      while (performance.now() < end);
      mostOnTheirWay = Math.max(mostOnTheirWay, sent.mock.calls.length - received);
      received += 1;
    },
  });
  expect(received).toBe(100);
  expect(mostOnTheirWay).toBeLessThanOrEqual(8);
});

test('a sender that waits ends when the receiver goes away', async () => {
  const { port1, port2 } = new MessageChannel();
  const ended = vi.fn();
  const send = async (_input: null, { emit, signal }: CallContext) => {
    while (!signal.aborted) await emit('text');
    ended();
  };
  new RpcPeer(asElectronPort(port1), { send }, vi.fn());
  // This side never confirms that it received something.
  port2.postMessage({ type: 'call', id: 1, method: 'send', input: null });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(ended).not.toHaveBeenCalled();
  port2.close();
  await vi.waitFor(() => expect(ended).toHaveBeenCalled());
});

test('returns results to the matching call', async () => {
  const { client } = connect();
  expect(await Promise.all([client.call('double', 2), client.call('double', 5)])).toEqual([4, 10]);
});

test('streams intermediate results in order before the final one', async () => {
  const { client } = connect();
  const received: number[] = [];
  const result = await client.call('count', 3, { onEvent: (value) => received.push(value) });
  expect({ result, received }).toEqual({ result: 'done', received: [1, 2, 3] });
});

test('cancels work on the other side', async () => {
  const { client, aborted } = connect();
  const controller = new AbortController();
  const call = client.call('wait', null, { signal: controller.signal });
  controller.abort();
  await expect(call).rejects.toSatisfy(isCancellation);
  expect(aborted).toHaveBeenCalledOnce();
});

test('passes on known errors and hides the details of others', async () => {
  const { client, report } = connect();
  await expect(client.call('fail', 'known')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect(report).not.toHaveBeenCalled();

  const error = await client.call('fail', 'unknown').catch((reason: unknown) => reason);
  expect(error).toMatchObject({ code: 'INTERNAL' });
  expect(String(error)).not.toContain('private');
  expect(report).toHaveBeenCalledOnce();
});

test('rejects unknown and inherited method names', async () => {
  const { client } = connect();
  for (const name of ['missing', 'constructor']) {
    await expect(client.call(name as 'double', 1)).rejects.toMatchObject({ code: 'INTERNAL' });
  }
});

test('fails open calls and stops their work when the connection ends', async () => {
  const { client, server, aborted } = connect();
  const call = client.call('wait', null);
  await client.call('double', 1);
  server.close();
  await expect(call).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  expect(aborted).toHaveBeenCalledOnce();
  await expect(client.call('double', 1)).rejects.toMatchObject({ code: 'UNAVAILABLE' });
});
