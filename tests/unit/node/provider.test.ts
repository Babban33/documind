import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { onTestFinished } from 'vitest';
import { RemoteProvider } from '../../../src/core/models/remote-provider';
import { RpcPeer, type RpcPort } from '../../../src/node-shared/rpc';
import type { AiService } from '../../../src/node-shared/services';
import { FakeProvider } from './fake-provider';
import { testProvider } from './provider-contract';

const model = { path: 'fake.gguf', architecture: 'fake' };
const models = { llm: model, embedding: model, reranker: model };

testProvider({ name: 'fake', create: () => new FakeProvider(), models });

/** Node's ports give the message itself, Electron's give an event with `data`. */
const asRpcPort = (port: MessagePort) =>
  Object.assign(Object.create(null) as object, {
    postMessage: (message: unknown) => port.postMessage(message),
    on: (event: 'message' | 'close', listener: (event: { data: unknown }) => void) =>
      port.on(event, (data: unknown) => listener({ data })),
    start: () => port.start(),
    close: () => port.close(),
  }) as unknown as RpcPort;

testProvider({
  name: 'remote',
  models,
  create: () => {
    const provider = new FakeProvider();
    const { port1, port2 } = new MessageChannel();
    onTestFinished(() => port1.close());
    new RpcPeer(
      asRpcPort(port2),
      {
        load: provider.load.bind(provider),
        unload: ({ kind }: AiService['unload']['input']) => provider.unload(kind),
        countTokens: ({ kind, texts }: AiService['countTokens']['input']) =>
          provider.countTokens(kind, texts),
        generate: (
          request: AiService['generate']['input'],
          { signal, emit }: { signal: AbortSignal; emit: (text: string) => void },
        ) => provider.generate(request, { signal, onText: emit }),
        embed: ({ texts }: AiService['embed']['input']) => provider.embed(texts),
        rank: ({ query, passages }: AiService['rank']['input']) => provider.rank(query, passages),
      },
      () => undefined,
    );
    const peer = new RpcPeer<AiService>(asRpcPort(port1), {}, () => undefined);
    return new RemoteProvider({ get: () => Promise.resolve(peer), stop: () => provider.stop() });
  },
});
