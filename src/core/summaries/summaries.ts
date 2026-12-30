import { and, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { citationMark } from '../../shared/domain/answer';
import type { SearchResult } from '../../shared/domain/search';
import type { Summary, SummaryScope, SummaryState } from '../../shared/domain/summaries';
import { AppError, describeError, isErrorCode } from '../../shared/errors';
import { type CheckedAnswer, checkAnswer } from '../answering/citations';
import { toStoredCitations } from '../answering/citation-store';
import type { Evidence } from '../answering/evidence';
import type { Database } from '../db/database';
import {
  documents,
  documentVersions,
  folders,
  jobs,
  summaries,
  summaryNotes,
  summarySources,
} from '../db/schema';
import type { JobContext, JobHandler, JobQueue } from '../jobs/queue';
import { folderWithDescendants } from '../library/library';
import type { Model } from '../models/models';
import type { AiRuntime } from '../models/runtime';
import { estimateTokens } from '../search/chunker';
import { type Search, spread } from '../search/search';
import { findChanges, readSegments, versionsToCompare } from './changes';
import {
  type Origins,
  quoteNotes,
  quoteSources,
  summaryMessages,
  type Task,
} from './summary-prompts';

interface SummariesOptions {
  db: Database;
  queue: () => JobQueue;
  search: Pick<Search, 'passages' | 'sample'>;
  runtime: Pick<AiRuntime, 'generate' | 'countTokens'>;
  /** The language model that the user chose. */
  chosenModel: () => Model | undefined;
  temperature: () => number;
}

export interface Target {
  scope: SummaryScope;
  /** Zero for the whole library. */
  targetId: number;
}

/** Text from the model with tags such as [S1], which stands for the first of its passages. */
interface Note {
  text: string;
  passages: SearchResult[];
}

/** Everything that a summary is made from. */
interface Material {
  passages: SearchResult[];
  versions: Map<number, number>;
  readCount: number;
  isSampled: boolean;
  fromVersion: number | null;
  origins?: Origins;
}

/** Tokens that the model reads in one step, which takes about 15 seconds on a laptop. */
const stepSize = 2500;
const smallestStep = 500;
const longestNotes = 400;
const longestSummary = 700;
/** The estimate of tokens can be too low. */
const estimateMargin = 1.3;
const instructionTokens = 400;
const documentsInStep = 8;
/** Tokens that are read of a folder before only parts of each document are used. */
const folderSize = 20_000;
const leastOfDocument = 250;
const mostDocuments = 400;
const mostPassages = 20;
const mostMissing = 30;

const keyOf = ({ scope, targetId }: Target) => `summarise:${scope}:${targetId}`;

/**
 * Writes summaries with the local model. Long texts are read in steps: notes about each part, then
 * a summary of the notes. Every statement keeps the tag of its passage through all steps.
 */
export class Summaries {
  readonly #options: SummariesOptions;

  constructor(options: SummariesOptions) {
    this.#options = options;
  }

  get(target: Target): SummaryState {
    const { db } = this.#options;
    const { scope, targetId } = target;
    const [job] = db
      .select()
      .from(jobs)
      .where(eq(jobs.key, keyOf(target)))
      .orderBy(desc(jobs.id))
      .limit(1)
      .all();
    const isActive = job?.status === 'queued' || job?.status === 'running';
    const hasNotes = db.select().from(summaryNotes).where(this.#notesOf(target)).get();
    const isStopped = job?.status === 'cancelled' || job?.status === 'failed';
    return {
      name: this.#nameOf(target),
      summary: this.#read(target),
      progress: isActive ? job.progress : null,
      error:
        job?.status === 'failed'
          ? describeError(isErrorCode(job.errorCode) ? job.errorCode : 'INTERNAL')
          : null,
      canContinue: isStopped && hasNotes !== undefined,
      hasChanges:
        (scope === 'document' || scope === 'change') &&
        versionsToCompare(db, targetId) !== undefined,
    };
  }

  /** Starts to write a summary, or continues with one that was stopped. */
  write(target: Target): void {
    const name = this.#nameOf(target);
    if (!this.#options.chosenModel()) throw new AppError('MODEL_NONE');
    const { scope, targetId } = target;
    const isDocument = scope === 'document' || scope === 'change';
    this.#options.queue().add({
      kind: 'summarise',
      key: keyOf(target),
      payload: { scope, targetId, name },
      ...(isDocument ? { documentId: targetId } : {}),
    });
  }

  async stop(target: Target): Promise<void> {
    await this.#options.queue().cancel({ key: keyOf(target) });
  }

  /** Deletes summaries of documents and folders that are not in the library any more. */
  removeUnused(): void {
    const { db } = this.#options;
    for (const table of [summaries, summaryNotes]) {
      db.delete(table)
        .where(
          sql`(${table.scope} IN ('document', 'change') AND ${table.targetId} NOT IN (SELECT id FROM documents))
            OR (${table.scope} = 'folder' AND ${table.targetId} NOT IN (SELECT id FROM folders))`,
        )
        .run();
    }
  }

  readonly job: JobHandler = {
    lane: 'summaries',
    run: async ({ payload }, context) => {
      const scope = payload['scope'] as SummaryScope;
      const target = { scope, targetId: Number(payload['targetId']) };
      const material = this.#collect(target);
      if (material.passages.length === 0) {
        if (scope !== 'change') throw new AppError('NO_TEXT');
        const text = 'The text of both versions is the same.';
        this.#store(target, material, { text, cited: [] }, false);
        return;
      }
      await this.#summarise(target, material, context);
    },
  };

  async #summarise(target: Target, material: Material, context: JobContext): Promise<void> {
    const { runtime, chosenModel, temperature } = this.#options;
    const { signal, progress } = context;
    const model = chosenModel();
    if (!model) throw new AppError('MODEL_NONE');
    const use = { priority: 'background', signal } as const;
    const { contextSize } = await runtime.countTokens('llm', [], use);
    const room = (contextSize - longestSummary - instructionTokens) / estimateMargin;
    const size = Math.max(smallestStep, Math.min(stepSize, room));

    const generate = async (task: Task, content: string) => {
      const maxTokens = task === 'final' ? longestSummary : longestNotes;
      const messages = summaryMessages(target.scope, task, content);
      return runtime.generate({ messages, maxTokens, temperature: temperature() }, use);
    };

    const usedKeys: string[] = [];
    /** Writes notes, unless an earlier attempt already did it for the same text. */
    const takeNotes = async (task: Task, content: string, passages: SearchResult[]) => {
      const key = createHash('sha256')
        .update(JSON.stringify([target, model.hash, summaryMessages(target.scope, task, content)]))
        .digest('hex');
      usedKeys.push(key);
      const { db } = this.#options;
      const known = db.select().from(summaryNotes).where(eq(summaryNotes.key, key)).get();
      if (known) return { text: known.text, passages };
      const result = await generate(task, content);
      signal.throwIfAborted();
      const text = toNote(result.text, result.stopReason === 'length', passages);
      db.insert(summaryNotes)
        .values({ key, ...target, text })
        .onConflictDoNothing()
        .run();
      return { text, passages };
    };

    const parts = divide(material.passages, size);
    let done = 0;
    // The steps that shorten the notes are only known later.
    const report = (left: number) => progress(++done / (done + left));

    let content = quoteSources(tag(material.passages), material.origins);
    let sources = material.passages;
    if (parts.length > 1) {
      let notes: Note[] = [];
      for (const [index, passages] of parts.entries()) {
        const quoted = quoteSources(tag(passages), material.origins);
        notes.push(await takeNotes('notes', quoted, passages));
        report(parts.length - index);
      }
      notes = notes.filter(({ text }) => text !== '');
      while (notes.length > 1 && estimateTokens(join(notes).text) > size) {
        const groups = group(notes, ({ text }) => estimateTokens(text), size);
        const shorter: Note[] = [];
        for (const [index, members] of groups.entries()) {
          const { text, passages } = join(members);
          shorter.push(
            members.length === 1
              ? { text, passages }
              : await takeNotes('shorten', quoteNotes(text), passages),
          );
          report(groups.length - index);
        }
        if (shorter.length === notes.length) break;
        notes = shorter;
      }
      const joined = join(notes);
      content = quoteNotes(joined.text);
      sources = joined.passages;
    }
    const result = await generate('final', content);
    signal.throwIfAborted();
    // The numbers of the places only help the model.
    const text = result.text.replace(/^[ \t*#-]*place \d+\W*?(?::\**|$)[ \t]*\n?/gim, '');
    let checked = checkAnswer(target.scope === 'change' ? text : result.text, tag(sources));
    if (target.scope === 'change') {
      checked = labelQuotes(checked, material.fromVersion);
      checked = addMissing(checked, tag(material.passages));
    }
    this.#store(target, material, checked, result.stopReason === 'length', model.name, usedKeys);
  }

  #store(
    target: Target,
    { versions, readCount, isSampled, fromVersion }: Material,
    { text, cited }: CheckedAnswer,
    isCut: boolean,
    modelName = '',
    usedKeys: string[] = [],
  ): void {
    this.#options.db.transaction((tx) => {
      tx.delete(summaries).where(this.#summaryOf(target)).run();
      const { summaryId } = tx
        .insert(summaries)
        .values({
          ...target,
          text,
          citations: toStoredCitations(tx, cited),
          fromVersion,
          isSampled,
          readCount,
          isCut,
          modelName,
        })
        .returning({ summaryId: summaries.id })
        .get();
      for (const [documentId, versionNumber] of versions) {
        tx.insert(summarySources).values({ summaryId, documentId, versionNumber }).run();
      }
      // The notes that were used make the next summary faster if only a part changes.
      tx.delete(summaryNotes)
        .where(and(this.#notesOf(target), notInArray(summaryNotes.key, usedKeys)))
        .run();
    });
  }

  #read(target: Target): Summary | null {
    const { db } = this.#options;
    const row = db.select().from(summaries).where(this.#summaryOf(target)).get();
    if (!row) return null;
    const sources = new Map(
      db
        .select()
        .from(summarySources)
        .where(eq(summarySources.summaryId, row.id))
        .all()
        .map(({ documentId, versionNumber }) => [documentId, versionNumber]),
    );
    const isDocument = target.scope === 'document' || target.scope === 'change';
    return {
      text: row.text,
      citations: this.#complete(row.citations),
      modelName: row.modelName,
      createdAt: row.createdAt.getTime(),
      versionNumber: isDocument ? (sources.get(target.targetId) ?? null) : null,
      fromVersion: row.fromVersion,
      documentCount: sources.size,
      readCount: row.readCount,
      isSampled: row.isSampled,
      isCut: row.isCut,
      outdated: compare(sources, this.#currentVersions(target)),
    };
  }

  /** Adds what became of the cited documents in the meantime. */
  #complete(stored: (typeof summaries.$inferSelect)['citations']): Summary['citations'] {
    const ids = stored.flatMap(({ documentId }) => documentId ?? []);
    const { db } = this.#options;
    const current = new Map(
      db
        .select({ id: documents.id, number: documentVersions.number })
        .from(documents)
        .leftJoin(documentVersions, eq(documentVersions.id, documents.currentVersionId))
        .where(inArray(documents.id, ids))
        .all()
        .map(({ id, number }) => [id, number ?? 0]),
    );
    return stored.map((citation) => {
      const number = current.get(citation.documentId ?? 0);
      return {
        ...citation,
        documentId: number === undefined ? null : citation.documentId,
        isOutdated: (number ?? 0) > citation.versionNumber,
      };
    });
  }

  #collect(target: Target): Material {
    const { search } = this.#options;
    const { scope, targetId } = target;
    const versions = this.#currentVersions(target);
    const material = { versions, readCount: versions.size, isSampled: false, fromVersion: null };
    if (scope === 'document') return { ...material, passages: search.passages(targetId) };
    if (scope === 'change') return { ...material, ...this.#collectChanges(targetId) };

    const all = [...versions.keys()];
    const read = new Set(spread(all).slice(0, mostDocuments));
    const share = Math.max(leastOfDocument, folderSize / Math.max(1, read.size));
    const isSmall = this.#sizeOf(target) <= folderSize;
    let isSampled = false;
    const passages = all.flatMap((documentId) => {
      if (!read.has(documentId)) return [];
      if (isSmall) return search.passages(documentId);
      const sample = takeShare(search.sample(documentId, mostPassages), share);
      isSampled ||= sample.isPartial;
      return sample.passages;
    });
    return { ...material, passages, readCount: read.size, isSampled };
  }

  #collectChanges(documentId: number) {
    const { db } = this.#options;
    const versions = versionsToCompare(db, documentId);
    const document = db
      .select({ name: documents.name, type: documents.type })
      .from(documents)
      .where(eq(documents.id, documentId))
      .get();
    if (!versions || !document) throw new AppError('NOT_FOUND');
    const { previous, current } = versions;
    const changes = findChanges(readSegments(db, previous.id), readSegments(db, current.id));
    // These passages are not in the index, so negative numbers stand for them.
    const origins = new Map(
      changes.map(({ kind, place }, index) => [
        -1 - index,
        { place, note: kind === 'removed' ? 'old text' : 'new text' },
      ]),
    );
    const passages = changes.map(({ kind, text, location }, index): SearchResult => ({
      chunkId: -1 - index,
      documentId,
      documentName: document.name,
      type: document.type,
      folderPath: '',
      versionNumber: kind === 'removed' ? previous.number : current.number,
      location,
      text,
      matches: [],
    }));
    return { passages, origins, fromVersion: previous.number };
  }

  /** The version in use of every document that belongs to the target. */
  #currentVersions({ scope, targetId }: Target): Map<number, number> {
    const rows = this.#options.db
      .select({ id: documents.id, number: documentVersions.number })
      .from(documents)
      .innerJoin(documentVersions, eq(documentVersions.id, documents.currentVersionId))
      .where(whereTarget({ scope, targetId }))
      .orderBy(documents.id)
      .all();
    return new Map(rows.map(({ id, number }) => [id, number]));
  }

  /** Estimates the tokens of all documents without reading them. */
  #sizeOf(target: Target): number {
    const row = this.#options.db
      .select({ characters: sql<number>`coalesce(sum(${documentVersions.characterCount}), 0)` })
      .from(documents)
      .innerJoin(documentVersions, eq(documentVersions.id, documents.currentVersionId))
      .where(whereTarget(target))
      .get();
    return (row?.characters ?? 0) / 4;
  }

  #nameOf({ scope, targetId }: Target): string {
    if (scope === 'collection') return '';
    const table = scope === 'folder' ? folders : documents;
    const row = this.#options.db
      .select({ name: table.name })
      .from(table)
      .where(eq(table.id, targetId))
      .get();
    if (!row) throw new AppError('NOT_FOUND');
    return row.name;
  }

  #summaryOf({ scope, targetId }: Target) {
    return and(eq(summaries.scope, scope), eq(summaries.targetId, targetId));
  }

  #notesOf({ scope, targetId }: Target) {
    return and(eq(summaryNotes.scope, scope), eq(summaryNotes.targetId, targetId));
  }
}

function whereTarget({ scope, targetId }: Target) {
  if (scope === 'collection') return undefined;
  return scope === 'folder'
    ? sql`${documents.folderId} IN ${folderWithDescendants(targetId)}`
    : eq(documents.id, targetId);
}

const tag = (passages: SearchResult[]) =>
  passages.map((passage, index) => ({ ...passage, tag: index + 1 }));

/** Turns a checked text back into tags. Statements that the passages do not support are left out. */
function toNote(text: string, isCut: boolean, passages: SearchResult[]): string {
  const { text: checked, cited } = checkAnswer(text, tag(passages));
  const lines = checked.split('\n');
  return (isCut && lines.length > 1 ? lines.slice(0, -1) : lines)
    .filter((line) => line.trim() !== '' && !line.includes('[[unconfirmed]]'))
    .map((line) =>
      line
        .replaceAll(' [[interpretation]]', '')
        .replace(/\[\[(\d+)\]\]/g, (_, number) => `[S${cited[Number(number) - 1]?.tag ?? 0}]`),
    )
    .join('\n');
}

const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * A small model sometimes only repeats the old and the new text. Then the reader has to know which
 * one is which.
 */
function labelQuotes({ text, cited }: CheckedAnswer, fromVersion: number | null): CheckedAnswer {
  const lines = text.split('\n').map((line) => {
    const sources = [...line.matchAll(/\[\[(\d+)\]\]/g)].map(
      ([, number]) => cited[Number(number) - 1],
    );
    const [first] = sources;
    if (!first || sources.some((source) => source?.versionNumber !== first.versionNumber)) {
      return line;
    }
    const known = new Set(sources.flatMap((source) => wordsOf(source?.text ?? '')));
    const words = wordsOf(line.replace(/\[\[[^\]]*\]\]/g, '').replace(/^\s*\d+[.)]/, ''));
    if (!words.every((word) => known.has(word))) return line;
    const label = first.versionNumber === fromVersion ? 'Before' : 'Now';
    return line.replace(/^(\s*(?:[-*+]\s+|\d+[.)]\s+)?)/, `$1**${label}:** `);
  });
  return { text: lines.join('\n'), cited };
}

/** A small model can miss a change, so the text always ends with those that it does not mention. */
function addMissing({ text, cited }: CheckedAnswer, all: Evidence[]): CheckedAnswer {
  const known = new Set(cited.map(({ chunkId }) => chunkId));
  const missing = all.filter(({ chunkId }) => !known.has(chunkId));
  if (missing.length === 0) return { text, cited };
  const listed = missing.slice(0, mostMissing);
  const marks = listed.map((_, index) => citationMark(cited.length + index + 1)).join(' ');
  const rest = missing.length - listed.length;
  const more = rest > 0 ? ` and ${rest} more` : '';
  return {
    text: `${text}\n\nChanged text that is not mentioned above: ${marks}${more}`,
    cited: [...cited, ...listed],
  };
}

/** Puts notes together and numbers their passages again. */
function join(notes: Note[]): Note {
  const passages: SearchResult[] = [];
  const texts = notes.map((note) =>
    note.text.replace(/\[S(\d+)\]/g, (_, number) => {
      const passage = note.passages[Number(number) - 1];
      if (!passage) return '';
      if (!passages.includes(passage)) passages.push(passage);
      return `[S${passages.indexOf(passage) + 1}]`;
    }),
  );
  return { text: texts.join('\n'), passages };
}

/** Divides items into groups that are not larger than the size, in their order. */
function group<Item>(items: Item[], sizeOf: (item: Item) => number, size: number): Item[][] {
  const groups: Item[][] = [];
  let used = Infinity;
  for (const item of items) {
    const needed = sizeOf(item);
    if (used + needed > size) {
      groups.push([]);
      used = 0;
    }
    groups.at(-1)?.push(item);
    used += needed;
  }
  return groups;
}

function divide(passages: SearchResult[], size: number): SearchResult[][] {
  const parts = group(passages, ({ text }) => estimateTokens(text) + 30, size);
  // Many short documents in one step would be too much to describe.
  return parts.flatMap((part) => {
    const byDocument = [...Map.groupBy(part, ({ documentId }) => documentId).values()];
    return Array.from({ length: Math.ceil(byDocument.length / documentsInStep) }, (_, index) =>
      byDocument.slice(index * documentsInStep, (index + 1) * documentsInStep).flat(),
    );
  });
}

/** Takes passages until their share is used, and puts them back into the order of the document. */
function takeShare(sample: SearchResult[], share: number) {
  const passages: SearchResult[] = [];
  let left = share;
  for (const passage of sample) {
    const tokens = estimateTokens(passage.text);
    if (tokens <= left) passages.push(passage);
    else if (passages.length === 0) {
      const length = Math.floor((passage.text.length * share) / tokens);
      passages.push({ ...passage, text: passage.text.slice(0, length).replace(/\s+\S*$/, '') });
    }
    left -= tokens;
    if (left <= 0) break;
  }
  const isPartial = passages.length < sample.length || left < 0 || sample.length === mostPassages;
  return { passages: passages.sort((a, b) => a.chunkId - b.chunkId), isPartial };
}

function compare(read: Map<number, number>, current: Map<number, number>): Summary['outdated'] {
  let added = 0;
  let changed = 0;
  for (const [id, number] of current) {
    const known = read.get(id);
    if (known === undefined) added += 1;
    else if (known !== number) changed += 1;
  }
  const removed = [...read.keys()].filter((id) => !current.has(id)).length;
  return added + changed + removed > 0 ? { added, changed, removed } : null;
}
