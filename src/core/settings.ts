import { defaultSettings, type Settings, settingsSchema } from '../shared/domain/settings';
import type { Database } from './db/database';
import { settings as settingsTable } from './db/schema';

/** Request validation leaves out missing settings, or gives them as undefined. */
export type SettingsChanges = { [K in keyof Settings]?: Settings[K] | undefined };

/** Reads and stores settings. A stored value that is no longer valid falls back to its default. */
export class SettingsStore {
  readonly #db: Database;
  readonly #listeners = new Set<(settings: Settings) => void>();
  #current: Settings;

  constructor(db: Database) {
    this.#db = db;
    const stored = Object.fromEntries(
      db
        .select()
        .from(settingsTable)
        .all()
        .map(({ key, value }) => [key, value]),
    );
    const valid = Object.entries(settingsSchema.shape).flatMap(([key, schema]) => {
      const parsed = schema.safeParse(stored[key]);
      return parsed.success ? [[key, parsed.data] as const] : [];
    });
    this.#current = { ...defaultSettings, ...Object.fromEntries(valid) };
  }

  get current(): Settings {
    return this.#current;
  }

  /** Calls the listener now and after every change. */
  watch(listener: (settings: Settings) => void): void {
    this.#listeners.add(listener);
    listener(this.#current);
  }

  update(requested: SettingsChanges): Settings {
    const changes = Object.fromEntries(
      Object.entries(requested).filter(([, value]) => value !== undefined),
    );
    this.#db.transaction((tx) => {
      for (const [key, value] of Object.entries(changes)) {
        tx.insert(settingsTable)
          .values({ key, value })
          .onConflictDoUpdate({ target: settingsTable.key, set: { value } })
          .run();
      }
    });
    this.#current = { ...this.#current, ...changes };
    for (const listener of this.#listeners) listener(this.#current);
    return this.#current;
  }
}
