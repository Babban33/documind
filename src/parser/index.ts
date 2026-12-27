import { isNetworkBlocked } from '../node-shared/network-probe';
import type { ServiceHandlers } from '../node-shared/rpc';
import type { WorkerService } from '../node-shared/services';
import { startBackgroundProcess } from '../node-shared/worker-process';

const { onConnect, createPeer } = startBackgroundProcess('parser');

const handlers: ServiceHandlers<WorkerService> = {
  isNetworkBlocked: () => isNetworkBlocked(),
};

onConnect((_peer, port) => createPeer(port, handlers));
