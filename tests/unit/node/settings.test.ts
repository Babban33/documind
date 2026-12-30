import { resolve } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';
import { openDatabase } from '../../../src/core/db/database';
import { settings as settingsTable } from '../../../src/core/db/schema';
import { SettingsStore } from '../../../src/core/settings';
import { defaultSettings } from '../../../src/shared/domain/settings';

function open() {
  const db = openDatabase({
    file: ':memory:',
    migrationsFolder: resolve(import.meta.dirname, '../../../drizzle'),
  });
  onTestFinished(() => void db.$client.close());
  return db;
}

test('stores changes and tells listeners', () => {
  const db = open();
  const store = new SettingsStore(db);
  const listener = vi.fn();
  store.watch(listener);
  expect(store.current).toEqual(defaultSettings);

  store.update({ theme: 'dark' });
  store.update({ theme: 'light', cpuThreads: 2 });
  expect(listener).toHaveBeenLastCalledWith({ ...defaultSettings, theme: 'light', cpuThreads: 2 });
  expect(new SettingsStore(db).current).toEqual(store.current);
});

test('replaces stored values that are not valid', () => {
  const db = open();
  db.insert(settingsTable)
    .values([
      { key: 'theme', value: 'purple' },
      { key: 'zoom', value: 1000 },
      { key: 'cpuThreads', value: 3 },
      { key: 'removed', value: true },
    ])
    .run();
  expect(new SettingsStore(db).current).toEqual({ ...defaultSettings, cpuThreads: 3 });
});
