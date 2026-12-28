import type { AnswerStep } from '../../shared/domain/chat';
import type { DocumentFilter } from '../../shared/domain/library';
import type { MeaningSearch, SearchResult } from '../../shared/domain/search';
import type { Settings } from '../../shared/domain/settings';
import { estimateTokens } from '../search/chunker';
import type { Search } from '../search/search';
import type { AiRuntime } from '../models/runtime';
import { type CheckedAnswer, checkAnswer } from './citations';
import { chooseEvidence, type Evidence, tagEvidence } from './evidence';
import {
  answerMessages,
  type Exchange,
  noAnswerMark,
  type QuestionKind,
  questionKinds,
  quoteSource,
  understandingRequest,
} from './prompts';
import { asksForCalculation } from './question-terms';
import type { TableQuestions } from './table-questions';

export interface Question {
  text: string;
  /** Oldest first. */
  history: Exchange[];
  /** The documents that may be used. All of them if this is missing. */
  documentIds?: number[] | undefined;
}

export interface AskOptions {
  signal?: AbortSignal | undefined;
  onStep?: ((step: AnswerStep) => void) | undefined;
  /** Receives everything that was written so far. */
  onText?: ((answer: CheckedAnswer) => void) | undefined;
}

export interface Answer extends CheckedAnswer {
  /** `insufficient`: the documents do not contain an answer, and the text is empty */
  status: 'answered' | 'insufficient';
  /** Whether the text is incomplete, because it reached the longest permitted answer. */
  isCut: boolean;
  /** Every passage that the model could use. */
  evidence: Evidence[];
  kind: QuestionKind;
  meaning: MeaningSearch;
  /** Documents that the evidence comes from, and all that could be used. */
  coverage: { used: number; total: number };
  /** What was asked for but could not be made, because no table has the numbers for it. */
  lacksTable: 'chart' | 'calculation' | null;
  /** A2UI messages that belong to the text. */
  attachments: unknown[];
}

interface AnsweringOptions {
  runtime: Pick<AiRuntime, 'generate' | 'countTokens'>;
  search: Pick<Search, 'run' | 'sample'>;
  tables: Pick<TableQuestions, 'answer' | 'compare'>;
  /** Every document that can be used, within the given ones. */
  documentIds: (filter: DocumentFilter) => number[];
  settings: () => Settings;
}

const longestAnswer = 800;
/** How long a person waits at most, in seconds, until the model has read the evidence. */
const readingTime = 10;
/** Tokens that a small model reads in one second on a laptop without a graphics processor. */
const assumedSpeed = 180;
const evidenceTokens = { least: 1200, most: 8000 };
/** Passages with a low rank rarely help, but take time to read. */
const mostPassages = 12;
const recentExchanges = 3;
const documentsToCompare = 4;
const documentsInOverview = 8;
/** Characters of each passage in an overview. */
const overviewLength = 900;

/** Answers questions from passages of the user's documents, and from nothing else. */
export class Answering {
  readonly #options: AnsweringOptions;
  /** Measured with each answer, because it differs a lot between computers and models. */
  #readingSpeed = assumedSpeed;

  constructor(options: AnsweringOptions) {
    this.#options = options;
  }

  async ask({ text, history, documentIds }: Question, options: AskOptions = {}): Promise<Answer> {
    const { runtime, settings, tables } = this.#options;
    const { signal, onStep, onText } = options;
    const use = {
      priority: 'interactive',
      signal,
      onLoading: () => onStep?.('loading'),
    } as const;

    onStep?.('understanding');
    const { question, kind: asked } = await this.#understand(
      text,
      history.slice(-recentExchanges),
      use,
    );
    const isCertain = asked === 'chart' || asked === 'calculation';
    const needsTable = isCertain || (asked === 'lookup' && asksForCalculation(question));
    const tableKind: 'chart' | 'calculation' = asked === 'chart' ? asked : 'calculation';
    // Without a suitable table, the text of the documents can still have the answer.
    const kind = isCertain ? 'lookup' : asked;

    onStep?.('searching');
    const filter: DocumentFilter = documentIds ? { documentIds } : {};
    const { results, meaning } = await this.#find(question, kind, filter, use);
    const total = this.#options.documentIds(filter).length;
    if (needsTable) {
      onStep?.('calculating');
      const calculated = await tables.answer(question, tableKind, documentIds, results, {
        ...use,
        isCertain,
      });
      if (calculated) {
        return {
          status: 'answered',
          ...calculated,
          isCut: false,
          evidence: calculated.cited,
          kind: tableKind,
          meaning,
          coverage: { used: 1, total },
          lacksTable: null,
        };
      }
    }
    if (kind === 'comparison') {
      const compared = await tables.compare(question, documentIds, results);
      if (compared) {
        return {
          status: 'answered',
          ...compared,
          isCut: false,
          evidence: compared.cited,
          kind,
          meaning,
          coverage: { used: compared.cited.length, total },
          lacksTable: null,
        };
      }
    }
    const evidence = await this.#fit(question, kind, results, use);
    const coverage = {
      used: new Set(evidence.map(({ documentId }) => documentId)).size,
      total,
    };
    const lacksTable: Answer['lacksTable'] = isCertain ? tableKind : null;
    const facts = { evidence, kind, meaning, coverage, lacksTable, attachments: [] };
    const insufficient: Answer = {
      status: 'insufficient',
      text: '',
      cited: [],
      isCut: false,
      ...facts,
    };
    if (evidence.length === 0) return insufficient;

    onStep?.('reading');
    const messages = answerMessages(question, kind, evidence);
    const start = performance.now();
    let firstText: number | undefined;
    let written = '';
    const { temperature } = settings();
    const result = await runtime.generate(
      { messages, maxTokens: longestAnswer, temperature },
      {
        ...use,
        onText: (piece) => {
          if (firstText === undefined) {
            firstText = performance.now();
            onStep?.('writing');
          }
          written += piece;
          if (!couldBeRefusal(written)) {
            onText?.(checkAnswer(written, evidence, { isComplete: false }));
          }
        },
      },
    );
    if (firstText !== undefined) this.#measure(messages, firstText - start);

    if (couldBeRefusal(result.text)) return insufficient;
    const isCut = result.stopReason === 'length';
    return { status: 'answered', ...checkAnswer(result.text, evidence), isCut, ...facts };
  }

  async #understand(text: string, history: Exchange[], use: Use) {
    const { messages, schema } = understandingRequest(text, history);
    const result = await this.#options.runtime.generate(
      { messages, schema, maxTokens: 300, temperature: 0 },
      use,
    );
    const parsed = parseObject(result.text);
    const rewritten = parsed['question'];
    return {
      question: typeof rewritten === 'string' && rewritten.trim() ? rewritten.trim() : text,
      kind: questionKinds.find((known) => known === parsed['kind']) ?? 'lookup',
    };
  }

  /** Returns passages that could be used, best first. */
  async #find(question: string, kind: QuestionKind, filter: DocumentFilter, use: Use) {
    const { search, documentIds } = this.#options;
    const find = (within: DocumentFilter, limit: number) =>
      search.run({ query: question, filter: within, limit, mode: 'hybrid' }, use);

    const found = await find(filter, 40);
    if (kind === 'lookup') return found;

    const ranked = [...new Set(found.results.map(({ documentId }) => documentId))];
    if (kind === 'comparison') {
      const compared = ranked.slice(0, documentsToCompare);
      const lists: SearchResult[][] = [];
      for (const documentId of compared) {
        lists.push((await find({ documentIds: [documentId] }, 8)).results);
      }
      return { ...found, results: alternate(lists) };
    }
    // Every chosen document counts, even if its passages have little in common with the question.
    const others = documentIds(filter).filter((id) => !ranked.includes(id));
    const shown = [...ranked, ...others].slice(0, documentsInOverview);
    return { ...found, results: alternate(shown.map((id) => search.sample(id, 6).map(shorten))) };
  }

  /** Chooses passages that the model can read in a reasonable time. */
  async #fit(
    question: string,
    kind: QuestionKind,
    results: SearchResult[],
    use: Use,
  ): Promise<Evidence[]> {
    if (results.length === 0) return [];
    const texts = [
      ...answerMessages(question, kind, []).map(({ content }) => content),
      ...tagEvidence(results).map((passage) => quoteSource(passage)),
    ];
    const { counts, contextSize } = await this.#options.runtime.countTokens('llm', texts, use);
    const [system = 0, user = 0, ...passages] = counts;
    const room = contextSize - system - user - longestAnswer - 100;
    const readable = Math.min(
      evidenceTokens.most,
      Math.max(evidenceTokens.least, this.#readingSpeed * readingTime),
    );
    // The passages were counted in the order of their documents.
    const tokensOf = new Map(
      tagEvidence(results).map(({ chunkId }, index) => [chunkId, passages[index] ?? 0]),
    );
    const candidates = results.map((result) => ({
      result,
      tokens: tokensOf.get(result.chunkId) ?? 0,
    }));
    const penalty = kind === 'lookup' ? 3 : 0;
    const budget = Math.min(room, readable);
    return tagEvidence(chooseEvidence(candidates, { budget, penalty, most: mostPassages }));
  }

  #measure(messages: { content: string }[], milliseconds: number): void {
    const tokens = messages.reduce((total, { content }) => total + estimateTokens(content), 0);
    const speed = tokens / (milliseconds / 1000);
    // One slow answer, for example while other programs were busy, must not decide alone.
    this.#readingSpeed = (this.#readingSpeed + speed) / 2;
  }
}

interface Use {
  priority: 'interactive';
  signal: AbortSignal | undefined;
  onLoading: () => void;
}

/** The start of a passage is enough to tell what it is about, and leaves room for others. */
function shorten(result: SearchResult): SearchResult {
  if (result.text.length <= overviewLength) return result;
  const cut = result.text.slice(0, overviewLength).replace(/\s+\S*$/, '');
  return { ...result, text: cut, matches: [] };
}

/** Whether a text is a refusal, or too short to tell. */
function couldBeRefusal(text: string): boolean {
  const start = text.replace(/^[\s"'*`[]+/, '');
  return noAnswerMark.startsWith(start) || start.startsWith(noAnswerMark);
}

function parseObject(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    // It was cut off.
    return {};
  }
}

/** Takes the first of each list, then the second of each list and so on. */
function alternate<Item>(lists: Item[][]): Item[] {
  const longest = Math.max(0, ...lists.map(({ length }) => length));
  return Array.from({ length: longest }, (_, index) =>
    lists.flatMap((list) => list.slice(index, index + 1)),
  ).flat();
}
