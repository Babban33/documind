import { count, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Overview, RecentEvent } from '../../shared/domain/overview';
import type { Database } from '../db/database';
import { comparisons, documents, documentVersions, folders, summaries } from '../db/schema';

const eventsToShow = 8;
const namesToShow = 3;
/** Versions that are looked at. A large folder becomes one event. */
const versionsToRead = 2000;
/** Documents that follow each other within this time belong together. */
const pauseBetweenEvents = 5 * 60_000;

/** Counts what is in the library and lists what happened lately. */
export function readOverview(db: Database): Overview {
  const totals = db
    .select({
      total: count(),
      ready: sql<number>`coalesce(sum(${documents.status} = 'ready'), 0)`,
      failed: sql<number>`coalesce(sum(${documents.status} IN ('failed', 'cancelled')), 0)`,
      missing: sql<number>`coalesce(sum(${documents.sourceMissing}), 0)`,
      pages: sql<number>`coalesce(sum(${documentVersions.unitCount}), 0)`,
    })
    .from(documents)
    .leftJoin(documentVersions, eq(documentVersions.id, documents.currentVersionId))
    .get();
  const { total = 0, ready = 0, failed = 0, missing = 0, pages = 0 } = totals ?? {};
  return {
    documents: { total, ready, failed, missing, processing: total - ready - failed },
    folders: db.select({ value: count() }).from(folders).get()?.value ?? 0,
    pages,
    recent: [...documentEvents(db), ...summaryEvents(db), ...comparisonEvents(db)]
      .sort((a, b) => b.at - a.at)
      .slice(0, eventsToShow),
  };
}

function documentEvents(db: Database): RecentEvent[] {
  const versions = db
    .select({
      id: documents.id,
      name: documents.name,
      number: documentVersions.number,
      at: documentVersions.createdAt,
    })
    .from(documentVersions)
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .orderBy(desc(documentVersions.id))
    .limit(versionsToRead)
    .all();
  const events: Extract<RecentEvent, { kind: 'added' | 'updated' }>[] = [];
  /** When the last document that was put into each kind of event arrived. */
  const open = new Map<string, { event: (typeof events)[number]; earliest: number }>();
  for (const { id, name, number, at } of versions) {
    const kind = number === 1 ? 'added' : 'updated';
    const time = at.getTime();
    const current = open.get(kind);
    if (current && current.earliest - time <= pauseBetweenEvents) {
      const { event } = current;
      current.earliest = time;
      // A document that changed several times counts once.
      if (event.documents.some((document) => document.id === id)) continue;
      event.count += 1;
      if (event.documents.length < namesToShow) event.documents.push({ id, name });
      continue;
    }
    if (events.length >= eventsToShow) break;
    const event = { kind, at: time, count: 1, documents: [{ id, name }] } as const;
    const added = { ...event, documents: [...event.documents] };
    events.push(added);
    open.set(kind, { event: added, earliest: time });
  }
  return events;
}

function summaryEvents(db: Database): RecentEvent[] {
  return db
    .select({
      scope: summaries.scope,
      targetId: summaries.targetId,
      createdAt: summaries.createdAt,
      documentName: documents.name,
      folderName: folders.name,
    })
    .from(summaries)
    .leftJoin(
      documents,
      sql`${summaries.scope} IN ('document', 'change') AND ${documents.id} = ${summaries.targetId}`,
    )
    .leftJoin(folders, sql`${summaries.scope} = 'folder' AND ${folders.id} = ${summaries.targetId}`)
    .orderBy(desc(summaries.createdAt))
    .limit(eventsToShow)
    .all()
    .flatMap(({ scope, targetId, createdAt, documentName, folderName }) => {
      const name = scope === 'collection' ? '' : (documentName ?? folderName);
      // The document or folder was removed a moment ago.
      if (name === null) return [];
      return [{ kind: 'summary' as const, at: createdAt.getTime(), scope, targetId, name }];
    });
}

function comparisonEvents(db: Database): RecentEvent[] {
  const rows = db
    .select({ key: comparisons.key, createdAt: comparisons.createdAt })
    .from(comparisons)
    .orderBy(desc(comparisons.createdAt))
    .limit(eventsToShow)
    .all()
    .map(({ key, createdAt }) => ({ ids: key.split(',').map(Number), at: createdAt.getTime() }));
  const names = new Map(
    db
      .select({ id: documents.id, name: documents.name })
      .from(documents)
      .where(
        inArray(
          documents.id,
          rows.flatMap(({ ids }) => ids),
        ),
      )
      .all()
      .map(({ id, name }) => [id, name]),
  );
  return rows.flatMap(({ ids, at }) => {
    const compared = ids.flatMap((id) => {
      const name = names.get(id);
      return name === undefined ? [] : [{ id, name }];
    });
    return compared.length === ids.length
      ? [{ kind: 'comparison' as const, at, documents: compared }]
      : [];
  });
}
