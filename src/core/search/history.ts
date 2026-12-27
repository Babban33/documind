import { desc, eq, notInArray } from 'drizzle-orm';
import type { Database } from '../db/database';
import { searchHistory } from '../db/schema';

const maximumEntries = 10;

/** Remembers the last searches on this computer. */
export class SearchHistory {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  /** Newest first. */
  list(): string[] {
    return this.#newest()
      .all()
      .map(({ query }) => query);
  }

  add(query: string): void {
    this.#db.transaction((tx) => {
      tx.delete(searchHistory).where(eq(searchHistory.query, query)).run();
      tx.insert(searchHistory).values({ query }).run();
      const kept = this.#newest()
        .all()
        .map(({ id }) => id);
      tx.delete(searchHistory).where(notInArray(searchHistory.id, kept)).run();
    });
  }

  clear(): void {
    this.#db.delete(searchHistory).run();
  }

  #newest() {
    return this.#db
      .select()
      .from(searchHistory)
      .orderBy(desc(searchHistory.id))
      .limit(maximumEntries);
  }
}
