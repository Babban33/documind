import { isNetworkBlocked } from '../node-shared/network-probe';
import type { ServiceHandlers } from '../node-shared/rpc';
import type { AiService } from '../node-shared/services';
import { detectGpu } from './engine';
import { inspectModel } from './inspect';
import { startBackgroundProcess } from '../node-shared/worker-process';

const { onConnect, createPeer } = startBackgroundProcess('ai');

const handlers: ServiceHandlers<AiService> = {
  isNetworkBlocked: () => isNetworkBlocked(),
  detectGpu: () => detectGpu(),
  inspectModel: ({ path }) => inspectModel(path),
};

onConnect((_peer, port) => createPeer(port, handlers));
