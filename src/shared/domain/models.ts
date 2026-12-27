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
