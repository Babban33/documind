export const modelKinds = ['llm', 'embedding', 'reranker'] as const;
export type ModelKind = (typeof modelKinds)[number];

/** Memory that a model needs, estimated from its file. All sizes are in bytes. */
export interface ModelNeeds {
  weights: number;
  /** For each possible context size in tokens, in ascending order. */
  contexts: [ContextNeeds, ...ContextNeeds[]];
}

interface ContextNeeds {
  size: number;
  memory: number;
}

/** What a model file says about itself. */
export interface ModelFacts {
  kind: ModelKind;
  architecture: string;
  title: string | null;
  license: string | null;
  contextLength: number | null;
  dimensions: number | null;
  needs: ModelNeeds;
}

export interface ModelItem {
  id: number;
  kind: ModelKind;
  /** The file name without its extension, because titles do not tell versions apart. */
  name: string;
  size: number;
  /** DocuMind has its own copy. Otherwise it uses the user's file where it is. */
  managed: boolean;
  isDefault: boolean;
  architecture: string;
  license: string | null;
  contextLength: number | null;
  /** Main or graphics memory that the model needs, in bytes. */
  memory: number;
  /** `missing`: the file was moved, changed or deleted. */
  state: 'fits' | 'memory-low' | 'too-large' | 'missing';
}

export interface AddModelsResult {
  added: string[];
  rejected: { name: string; message: string }[];
}
