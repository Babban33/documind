import { isNetworkBlocked } from '../node-shared/network-probe';
import type { ServiceHandlers } from '../node-shared/rpc';
import type { AiService } from '../node-shared/services';
import { detectGpu } from './engine';
import { inspectModel } from './inspect';
import { LlamaProvider } from './llama-provider';
import { startBackgroundProcess } from '../node-shared/worker-process';

const { log, onConnect, createPeer } = startBackgroundProcess('ai');
const provider = new LlamaProvider((error) => log.error('model-failed', error));

const handlers: ServiceHandlers<AiService> = {
  isNetworkBlocked: () => isNetworkBlocked(),
  detectGpu: () => detectGpu(),
  inspectModel: ({ path }) => inspectModel(path),
  load: (request) => provider.load(request),
  unload: ({ kind }) => provider.unload(kind),
  countTokens: ({ kind, texts }) => provider.countTokens(kind, texts),
  generate: (request, { signal, emit }) =>
    provider.generate(request, { signal, onText: (text) => void emit(text) }),
  embed: ({ texts }) => provider.embed(texts),
  rank: ({ query, passages }) => provider.rank(query, passages),
};

onConnect((_peer, port) => createPeer(port, handlers));
