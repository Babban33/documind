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
const structured = provider.answer;
/** Chooses the last column of the first table, for each value of its second column. */
const choice = { value: 'T1C3', labels: 'T1C2', calculation: 'sum', period: 'none', split: 'none' };
/** Repeats the first source, unless the question contains a word with a special meaning. */
provider.answer = (request) => {
  const prompt = request.messages.at(-1)?.content ?? '';
  if (request.schema) {
    const names = 'properties' in request.schema ? request.schema.properties : {};
    if ('labels' in names) {
      const isPie = prompt.includes('pie');
      return JSON.stringify({ ...choice, chart: isPie ? 'pie' : 'bar', filters: [] });
    }
    return 'kind' in names && prompt.includes('chart')
      ? JSON.stringify({ kind: 'chart' })
      : structured(request);
  }
  const question = prompt.slice(prompt.lastIndexOf('Question: '));
  provider.pause = question.includes('slowly') ? 50 : 0;
  if (question.includes('slowly')) return 'Word '.repeat(500);
  if (question.includes('unknown')) return 'NO_ANSWER';
  const [, source = ''] = /<source[^>]*>\n([^]*?)\n<\/source>/.exec(prompt) ?? [];
  return `${source} [S1]`;
};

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
