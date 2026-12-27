import { basename } from 'node:path';
import { isNetworkBlocked } from '../../../src/node-shared/network-probe';
import type { ServiceHandlers } from '../../../src/node-shared/rpc';
import type { AiService } from '../../../src/node-shared/services';
import { startBackgroundProcess } from '../../../src/node-shared/worker-process';
import { modelKinds } from '../../../src/shared/domain/models';
import { FakeProvider } from '../../unit/node/fake-provider';

// Takes the place of the AI process. The files that it accepts as models only need a name that
// starts with the kind of the model.

const { onConnect, createPeer } = startBackgroundProcess('ai');
const provider = new FakeProvider();

const handlers: ServiceHandlers<AiService> = {
  isNetworkBlocked: () => isNetworkBlocked(),
  detectGpu: () => null,
  inspectModel: ({ path }) => ({
    kind: modelKinds.find((kind) => basename(path).startsWith(kind)) ?? 'llm',
    architecture: 'fake',
    title: null,
    license: null,
    contextLength: 8192,
    dimensions: 64,
    needs: { weights: 1, contexts: [{ size: 8192, memory: 1 }] },
  }),
  load: (request) => provider.load(request),
  unload: ({ kind }) => provider.unload(kind),
  countTokens: ({ kind, texts }) => provider.countTokens(kind, texts),
  generate: (request, { signal, emit }) => provider.generate(request, { signal, onText: emit }),
  embed: ({ texts }) => provider.embed(texts),
  rank: ({ query, passages }) => provider.rank(query, passages),
};

onConnect((_peer, port) => createPeer(port, handlers));
