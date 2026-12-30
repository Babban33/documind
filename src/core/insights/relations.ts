import { and, asc, count, desc, eq, inArray, or, sql } from 'drizzle-orm';
import type {
  DocumentName,
  RelatedDocument,
  SharedPassage,
  SharedText,
  SharedTextPage,
  Topics,
} from '../../shared/domain/insights';
import type { Source } from '../../shared/domain/source';
import { AppError } from '../../shared/errors';
import type { Database } from '../db/database';
import {
  documentAnalyses,
  documents,
  documentTerms,
  documentVersions,
  segments,
  sharedTexts,
} from '../db/schema';
import { type Library, matchesFilter } from '../library/library';
import { readDocumentWords } from './analysis';
import { findCommonPassages } from './similarity';
import {
  commonTerms,
  describeGroup,
  groupBySubject,
  relatedFrom,
  similarityOf,
  type TermVector,
  weigh,
} from './topics';

/** Terms with the most weight, which are enough to tell subjects apart. */
const termsToCompare = 50;
const mostCandidates = 300;
const mostRelated = 10;
const termsToShow = 4;
const mostPassages = 200;

/** Shows how documents belong together. Nothing here needs a model. */
export class Relations {
  readonly #db: Database;
  readonly #library: Library;
  #topics: { key: string; result: Promise<Topics> } | undefined;

  constructor(db: Database, library: Library) {
    this.#db = db;
    this.#library = library;
  }

  /** Documents with the same text or about the same subject, closest first. */
  related(documentId: number): RelatedDocument[] {
    const candidates = this.#db.all<{ id: number }>(sql`
      SELECT other.document_id AS id FROM document_terms mine
      JOIN document_terms other ON other.term = mine.term AND other.document_id <> mine.document_id
      WHERE mine.document_id = ${documentId}
      GROUP BY other.document_id ORDER BY count(*) DESC LIMIT ${mostCandidates}`);
    const vectors = this.#vectors([documentId, ...candidates.map(({ id }) => id)]);
    const own = vectors.get(documentId) ?? new Map<string, number>();

    const shares = new Map(
      this.#db
        .select()
        .from(sharedTexts)
        .where(or(eq(sharedTexts.firstId, documentId), eq(sharedTexts.secondId, documentId)))
        .all()
        .map(({ firstId, secondId, firstShare, secondShare }) =>
          firstId === documentId
            ? [secondId, { share: firstShare, otherShare: secondShare }]
            : [firstId, { share: secondShare, otherShare: firstShare }],
        ),
    );
    const found = [...new Set([...shares.keys(), ...vectors.keys()])]
      .filter((id) => id !== documentId)
      .map((id) => {
        const vector = vectors.get(id) ?? new Map<string, number>();
        const { share = 0, otherShare = 0 } = shares.get(id) ?? {};
        const similarity = similarityOf(own, vector);
        const common = Math.max(share, otherShare);
        return { id, vector, share, otherShare, similarity, common };
      })
      .filter(({ similarity, common }) => similarity >= relatedFrom || common >= relatedFrom)
      .sort((a, b) => b.similarity + b.common - (a.similarity + a.common))
      .slice(0, mostRelated);

    const names = this.#names(found.map(({ id }) => id));
    const terms = new Map(
      found.map(({ id, vector }) => [id, commonTerms(own, vector, termsToShow)]),
    );
    const labels = this.#labels([...terms.values()].flat(), [documentId]);
    return found.flatMap(({ id, share, otherShare }) => {
      const name = names.get(id);
      const shown = (terms.get(id) ?? []).map((term) => labels.get(term) ?? term);
      return name ? [{ ...name, terms: shown, share, otherShare }] : [];
    });
  }

  /** Pairs of documents with text in common. Those that differ least come first. */
  sharedTexts(
    { documentId, documentIds }: { documentId?: number | undefined; documentIds?: number[] },
    offset: number,
    limit: number,
  ): SharedTextPage {
    const { firstId, secondId, firstShare, secondShare } = sharedTexts;
    const condition = and(
      documentId === undefined ? undefined : or(eq(firstId, documentId), eq(secondId, documentId)),
      documentIds && and(inArray(firstId, documentIds), inArray(secondId, documentIds)),
    );
    const total = this.#db.select({ value: count() }).from(sharedTexts).where(condition).get();
    const rows = this.#db
      .select()
      .from(sharedTexts)
      .where(condition)
      .orderBy(
        desc(sql`max(${firstShare}, ${secondShare})`),
        desc(sharedTexts.words),
        firstId,
        secondId,
      )
      .limit(limit)
      .offset(offset)
      .all();
    const names = this.#names(rows.flatMap((row) => [row.firstId, row.secondId]));
    const items = rows.flatMap((row): SharedText[] => {
      const [first, second] = [names.get(row.firstId), names.get(row.secondId)];
      const { words, firstShare: share, secondShare: otherShare } = row;
      return first && second
        ? [{ first, second, words, firstShare: share, secondShare: otherShare }]
        : [];
    });
    return { total: total?.value ?? 0, items };
  }

  /** The passages that two documents have in common, in the order of the first one. */
  passages(firstId: number, secondId: number): SharedPassage[] {
    const [first, second] = [this.#text(firstId), this.#text(secondId)];
    const found: SharedPassage[] = [];
    for (const passage of findCommonPassages(first.words, second.words)) {
      // A source shows one page or section, so a passage that goes on there is divided.
      let done = 0;
      while (done < passage.length) {
        const from = [passage.first + done, passage.second + done] as const;
        const isSame = (offset: number) =>
          first.words.texts[from[0] + offset] === first.words.texts[from[0]] &&
          second.words.texts[from[1] + offset] === second.words.texts[from[1]];
        let length = 1;
        while (done + length < passage.length && isSame(length)) length += 1;
        found.push({
          first: first.source(from[0], length),
          second: second.source(from[1], length),
          words: length,
        });
        done += length;
      }
      if (found.length >= mostPassages) break;
    }
    return found.slice(0, mostPassages);
  }

  #text(documentId: number) {
    const document = this.#db
      .select({
        documentName: documents.name,
        folderId: documents.folderId,
        versionId: documentVersions.id,
        versionNumber: documentVersions.number,
      })
      .from(documents)
      .innerJoin(documentVersions, eq(documentVersions.id, documents.currentVersionId))
      .where(eq(documents.id, documentId))
      .get();
    if (!document) throw new AppError('NOT_FOUND');
    const { documentName, folderId, versionId, versionNumber } = document;
    const folderPath = this.#library.folderPaths().get(folderId ?? 0) ?? '';
    const texts = this.#db
      .select({ text: segments.text, location: segments.location })
      .from(segments)
      .where(eq(segments.versionId, versionId))
      .orderBy(asc(segments.ordinal))
      .all();
    const words = readDocumentWords(this.#db, versionId);
    const source = (first: number, length: number): Source => {
      const segment = texts[words.texts[first] ?? 0];
      if (!segment) throw new AppError('NOT_FOUND');
      const excerpt = segment.text.slice(words.starts[first], words.ends[first + length - 1]);
      return {
        documentId,
        documentName,
        folderPath,
        versionNumber,
        location: segment.location,
        excerpt,
      };
    };
    return { words, source };
  }

  /** Groups documents by their subject. The result is kept until a document changes. */
  topics(folderId?: number): Promise<Topics> {
    const state = this.#db.get<{ number: number; versions: number; total: number }>(sql`
      SELECT count(*) AS number, coalesce(sum(version_id), 0) AS versions,
        (SELECT count(*) FROM documents) AS total
      FROM document_analyses`);
    const key = JSON.stringify([folderId, state]);
    if (this.#topics?.key !== key) {
      const result = this.#findTopics(folderId);
      this.#topics = { key, result };
      result.catch(() => (this.#topics = undefined));
    }
    return this.#topics.result;
  }

  async #findTopics(folderId: number | undefined): Promise<Topics> {
    const filter = folderId === undefined ? {} : { folderId };
    const rows = this.#db
      .select({ id: documents.id, versionId: documentAnalyses.versionId })
      .from(documents)
      .leftJoin(documentAnalyses, eq(documentAnalyses.documentId, documents.id))
      .where(and(matchesFilter(filter), sql`${documents.currentVersionId} IS NOT NULL`))
      .orderBy(asc(documents.id))
      .all();
    const vectors = this.#vectors(
      rows.filter(({ versionId }) => versionId !== null).map(({ id }) => id),
    );
    const names = this.#names([...vectors.keys()]);
    const list = [...vectors];
    const groups = await groupBySubject(list.map(([, vector]) => vector));

    const documentsOf = (group: number[]) =>
      group.flatMap((index) => names.get(list[index]?.[0] ?? 0) ?? []);
    const described = groups
      .filter((group) => group.length > 1)
      .map((group) => ({
        group,
        terms: describeGroup(
          group.map((index) => list[index]?.[1] ?? new Map<string, number>()),
          termsToShow,
        ),
      }));
    const labels = this.#labels(described.flatMap(({ terms }) => terms));
    return {
      topics: described.map(({ group, terms }) => ({
        terms: terms.map((term) => labels.get(term) ?? term),
        documents: documentsOf(group),
      })),
      others: groups.filter((group) => group.length === 1).flatMap(documentsOf),
      waiting: rows.filter(({ versionId }) => versionId === null).length,
    };
  }

  /** The most important terms of each document, compared with the whole library. */
  #vectors(ids: number[]): Map<number, TermVector> {
    const total = this.#db.select({ value: count() }).from(documentAnalyses).get()?.value ?? 0;
    const rows = this.#db.all<{ id: number; term: string; count: number; users: number }>(sql`
      SELECT chosen.document_id AS id, chosen.term AS term, chosen.count AS count, used.number AS users
      FROM document_terms chosen
      JOIN (SELECT term, count(*) AS number FROM document_terms GROUP BY term) used
        ON used.term = chosen.term
      WHERE chosen.document_id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`);
    const users = new Map(rows.map((row) => [row.term, row.users]));
    const byDocument = Map.groupBy(rows, ({ id }) => id);
    return new Map(
      ids.map((id) => {
        const all = weigh(byDocument.get(id) ?? [], (term) => users.get(term) ?? 1, total);
        const best = [...all].sort((a, b) => b[1] - a[1]).slice(0, termsToCompare);
        const length = Math.hypot(...best.map(([, weight]) => weight)) || 1;
        return [id, new Map(best.map(([term, weight]) => [term, weight / length]))];
      }),
    );
  }

  #names(ids: number[]): Map<number, DocumentName> {
    const paths = this.#library.folderPaths();
    const rows = this.#db
      .select({ id: documents.id, name: documents.name, folderId: documents.folderId })
      .from(documents)
      .where(sql`${documents.id} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`)
      .all();
    return new Map(
      rows.map(({ id, name, folderId }) => [
        id,
        { id, name, folderPath: paths.get(folderId ?? 0) ?? '' },
      ]),
    );
  }

  /** How documents write each term. */
  #labels(terms: string[], ids?: number[]): Map<string, string> {
    const rows = this.#db
      .select({ term: documentTerms.term, label: documentTerms.label })
      .from(documentTerms)
      .where(
        and(
          sql`${documentTerms.term} IN (SELECT value FROM json_each(${JSON.stringify(terms)}))`,
          ids && inArray(documentTerms.documentId, ids),
        ),
      )
      .orderBy(asc(documentTerms.count))
      .all();
    return new Map(rows.map(({ term, label }) => [term, label]));
  }
}
