import type { ModelFacts, ModelKind, ModelNeeds } from '../shared/domain/models';
import { AppError } from '../shared/errors';
import { getEngine } from './engine';
import { readGgufHeader } from './gguf';

const chatContexts = [2048, 4096, 8192, 16_384, 32_768];
/** Passages are short, so a longer context would only use memory. */
const passageContexts = [1024, 2048];

/** Values of `pooling_type`, which says how a model turns its output into one vector. */
const poolingNone = 0;
const poolingRank = 4;

/** Describes a model file without loading it. Fails if the engine could not use it. */
export async function inspectModel(path: string): Promise<ModelFacts> {
  const { metadata, dataStart, size } = await readGgufHeader(path);
  const text = (key: string) => {
    const value = metadata.get(key);
    return typeof value === 'string' && value.trim() ? value.trim().slice(0, 200) : null;
  };
  const architecture = text('general.architecture');
  if (!architecture) throw new AppError('MODEL_INVALID');
  if (Number(metadata.get('split.count') ?? 1) > 1) throw new AppError('MODEL_SPLIT');
  // Other types are additions to a model, such as its image encoder.
  if ((text('general.type') ?? 'model') !== 'model') throw new AppError('MODEL_UNSUPPORTED');

  const engine = await getEngine('cpu');
  const { readGgufFileInfo, GgufInsights } = await import('node-llama-cpp');
  const info = await readGgufFileInfo(path, { sourceType: 'filesystem', logWarnings: false });
  const insights = await GgufInsights.from(info, engine);
  if (!insights.isSupportedByLlamaCpp) throw new AppError('MODEL_UNSUPPORTED');
  if (dataStart + insights.modelSize > size) throw new AppError('MODEL_INVALID');

  const pooling = Number(metadata.get(`${architecture}.pooling_type`) ?? poolingNone);
  const kind = kindOf(architecture, pooling, insights.supportsRanking);
  const contextLength = insights.trainContextSize ?? null;
  const estimate = async (contextSize: number) => {
    const { cpuRam } = await insights.estimateContextResourceRequirementsV2({
      contextSize,
      modelGpuLayers: 0,
      isEmbeddingContext: kind !== 'llm',
    });
    return { size: contextSize, memory: cpuRam };
  };
  const possible = kind === 'llm' ? chatContexts : passageContexts;
  const [first = 0, ...others] = possible;
  const contexts: ModelNeeds['contexts'] = [
    await estimate(Math.min(first, contextLength ?? first)),
    ...(await Promise.all(others.filter((n) => n <= (contextLength ?? 0)).map(estimate))),
  ];

  return {
    kind,
    architecture,
    title: text('general.name'),
    license: text('general.license'),
    contextLength,
    dimensions: insights.embeddingVectorSize ?? null,
    needs: { weights: insights.modelSize, contexts },
  };
}

function kindOf(architecture: string, pooling: number, supportsRanking: boolean): ModelKind {
  if (pooling === poolingRank || supportsRanking) return 'reranker';
  return pooling !== poolingNone || architecture.includes('bert') ? 'embedding' : 'llm';
}
