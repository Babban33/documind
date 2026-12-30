import { type FSWatcher, watch } from 'node:fs';
import { dirname, join } from 'node:path';
import { isIgnored, isInside } from './folder-scanner';

interface WatcherOptions {
  /** The application writes to its own files all the time. */
  ownFolder: string;
  /** Called with folders in which something changed. */
  onChange: (paths: string[]) => void;
  onError: (error: unknown) => void;
  /** Programs often write a file in several steps. */
  quietMs?: number;
  longestWaitMs?: number;
}

/** More places than this are searched together, from the watched folder down. */
const mostPlaces = 20;

/** Notices changes in folders while the application runs. Looking at them is left to a scan. */
export class FolderWatcher {
  readonly #options: WatcherOptions;
  readonly #watchers = new Map<string, FSWatcher>();
  /** Changed places by watched folder. */
  readonly #changed = new Map<string, Set<string>>();
  #timer: NodeJS.Timeout | undefined;
  #firstChange = 0;

  constructor(options: WatcherOptions) {
    this.#options = options;
  }

  /** Watches exactly these folders. */
  update(paths: string[]): void {
    for (const [path, watcher] of this.#watchers) {
      if (paths.includes(path)) continue;
      watcher.close();
      this.#watchers.delete(path);
    }
    for (const path of paths) {
      if (!this.#watchers.has(path)) this.#watch(path);
    }
  }

  close(): void {
    this.update([]);
    clearTimeout(this.#timer);
  }

  #watch(folder: string): void {
    const onError = (error: unknown) => {
      this.#watchers.get(folder)?.close();
      this.#watchers.delete(folder);
      // The folder itself was probably removed, which a scan will notice.
      this.#note(folder, folder);
      this.#options.onError(error);
    };
    try {
      const watcher = watch(folder, { recursive: true }, (_event, name) => {
        if (name === null) return this.#note(folder, folder);
        const path = join(folder, name);
        const isOwn = isInside(this.#options.ownFolder, path);
        if (isOwn || name.split(/[\\/]/).some(isIgnored)) return;
        this.#note(folder, dirname(path));
      });
      watcher.on('error', onError);
      this.#watchers.set(folder, watcher);
    } catch (error) {
      onError(error);
    }
  }

  #note(folder: string, place: string): void {
    const places = this.#changed.get(folder) ?? new Set();
    this.#changed.set(folder, places.add(places.size < mostPlaces ? place : folder));
    const { quietMs = 2000, longestWaitMs = 30_000 } = this.#options;
    const now = Date.now();
    if (!this.#timer) this.#firstChange = now;
    clearTimeout(this.#timer);
    const wait = Math.max(0, Math.min(quietMs, this.#firstChange + longestWaitMs - now));
    this.#timer = setTimeout(() => this.#report(), wait);
  }

  #report(): void {
    this.#timer = undefined;
    const places = [...this.#changed.values()].flatMap((changed) => [...changed]);
    this.#changed.clear();
    this.#options.onChange(
      places.filter((path) => !places.some((other) => other !== path && isInside(other, path))),
    );
  }
}
