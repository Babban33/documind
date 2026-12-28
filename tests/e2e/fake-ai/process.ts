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
/** Says about each aspect what the first sentence that contains its name says. */
function compare(prompt: string, names: string[]): string {
  const aspects = new Map(
    [...prompt.matchAll(/^(aspect\d+): (.*)$/gm)].map(([, name = '', aspect = '']) => [
      name,
      aspect,
    ]),
  );
  const sentences = [...prompt.matchAll(/<source tag="(\w+)"[^>]*>\n([^]*?)\n<\/source>/g)].flatMap(
    ([, source, text = '']) => text.split(/(?<=\.)\s+/).map((finding) => ({ source, finding })),
  );
  const answers = names.map((name) => {
    const aspect = (aspects.get(name) ?? '').toLowerCase();
    const found = sentences.find(({ finding }) => finding.toLowerCase().includes(aspect));
    return [name, found ? { mentioned: 'yes', ...found } : { mentioned: 'no', source: 'none' }];
  });
  return JSON.stringify(Object.fromEntries(answers));
}

/** Repeats the first source, unless the question contains a word with a special meaning. */
provider.answer = (request) => {
  // Without the marks in front of quoted lines.
  const prompt = (request.messages.at(-1)?.content ?? '').replace(/^> /gm, '');
  if (request.schema) {
    const names = 'properties' in request.schema ? request.schema.properties : {};
    if ('labels' in names) {
      const isPie = prompt.includes('pie');
      return JSON.stringify({ ...choice, chart: isPie ? 'pie' : 'bar', filters: [] });
    }
    if ('people' in names) {
      const people = prompt.match(/[A-Z][a-z]+ [A-Z][a-z]+(?= signed)/g) ?? [];
      return JSON.stringify({
        people: [...people, 'Invented Person'],
        organisations: [],
        places: [],
      });
    }
    if ('aspects' in names) return JSON.stringify({ aspects: ['Deposit', 'Weather'] });
    if ('aspect1' in names) return compare(prompt, Object.keys(names));
    return 'kind' in names && prompt.includes('chart')
      ? JSON.stringify({ kind: 'chart' })
      : structured(request);
  }
  const question = prompt.slice(prompt.lastIndexOf('Question: '));
  provider.pause = question.includes('slowly') ? 50 : 0;
  if (question.includes('slowly')) return 'Word '.repeat(500);
  if (question.includes('unknown')) return 'NO_ANSWER';
  // An engine can put what it was given into the message of an error.
  if (question.includes('fails')) throw new Error(prompt);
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
  generate: (request, { signal, emit }) =>
    provider.generate(request, { signal, onText: (text) => void emit(text) }),
  embed: ({ texts }) => provider.embed(texts),
  rank: ({ query, passages }) => provider.rank(query, passages),
};

onConnect((_peer, port) => createPeer(port, handlers));
