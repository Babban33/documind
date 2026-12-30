import type { Model } from './models';

interface Prompts {
  query: string;
  passage: string;
}

/**
 * Many embedding models were trained with a text before each question and passage, and find less
 * without it. The files do not contain these texts. They come from the description of each model.
 */
const known: [pattern: RegExp, prompts: Prompts][] = [
  [/nomic-?embed/, { query: 'search_query: ', passage: 'search_document: ' }],
  [/\be5\b/, { query: 'query: ', passage: 'passage: ' }],
  [/embedding-?gemma/, { query: 'task: search result | query: ', passage: 'title: none | text: ' }],
  [
    /qwen3-?embedding/,
    {
      query: 'Instruct: Given a question, retrieve passages that answer the question\nQuery: ',
      passage: '',
    },
  ],
  [
    /(bge-(small|base|large)-en|mxbai-embed|snowflake-arctic-embed)/,
    { query: 'Represent this sentence for searching relevant passages: ', passage: '' },
  ],
];

export function embeddingPrompts({ name, metadata }: Pick<Model, 'name' | 'metadata'>): Prompts {
  // Titles use spaces where file names use hyphens.
  const names = [name, metadata.title ?? ''].map((text) =>
    text.toLowerCase().replace(/[ _]/g, '-'),
  );
  const found = known.find(([pattern]) => names.some((text) => pattern.test(text)));
  return found?.[1] ?? { query: '', passage: '' };
}
