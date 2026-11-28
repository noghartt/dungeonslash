/**
 * Versioned save / load on a key-value storage (localStorage in the browser, anything with the same three
 * methods in tests).
 *
 * A save is an envelope `{ app, version, savedAt, data }`. On load, `migrations[v]` upgrades data from version
 * `v` to `v + 1` until it reaches the current version; a save from a NEWER version is refused, never guessed at.
 * A save that cannot be read is moved to `<key>.corrupt` so the player's data is not silently destroyed.
 */

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SaveEnvelope {
  app: string;
  version: number;
  /** Epoch milliseconds. */
  savedAt: number;
  data: unknown;
}

/** Upgrades data of version N (the record key) to version N + 1. */
export type Migration = (data: unknown) => unknown;

export interface SaveOptions<T> {
  key: string;
  /** Current data version. */
  version: number;
  /** Tag written into the envelope; a save with another tag is rejected. */
  app?: string;
  migrations?: Record<number, Migration>;
  /** Last line of defence after migrations: return problems (empty = fine). */
  validate?: (data: unknown) => string[];
  /** Default: `globalThis.localStorage` when it exists, else an in-memory storage. */
  storage?: KeyValueStorage;
  /** Clock for `savedAt` (tests). */
  now?: () => number;
}

export type LoadFailure = 'empty' | 'corrupt' | 'foreign' | 'newer' | 'migration' | 'invalid' | 'storage';

export type LoadResult<T> =
  | { ok: true; data: T; version: number; migratedFrom?: number; savedAt: number }
  | { ok: false; reason: LoadFailure; message: string };

export interface SaveManager<T> {
  readonly key: string;
  /** True when something is stored under the key (readable or not). */
  exists(): boolean;
  load(): LoadResult<T>;
  /** False when the storage refused (quota, private mode). */
  save(data: T): boolean;
  clear(): void;
  /** The envelope as text, for export to a file / clipboard. */
  serialize(data: T): string;
  /** Parse, migrate and validate text without touching the storage. */
  parse(text: string): LoadResult<T>;
}

export function createMemoryStorage(initial: Record<string, string> = {}): KeyValueStorage & { dump(): Record<string, string> } {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
    dump: () => Object.fromEntries(map),
  };
}

/** `localStorage` when usable (it throws in some privacy modes), else memory. */
export function defaultStorage(): KeyValueStorage {
  try {
    const ls = (globalThis as { localStorage?: KeyValueStorage }).localStorage;
    if (ls) {
      const probe = '__ds_probe__';
      ls.setItem(probe, '1');
      ls.removeItem(probe);
      return ls;
    }
  } catch {
    // fall through
  }
  return createMemoryStorage();
}

export function createSaveManager<T>(options: SaveOptions<T>): SaveManager<T> {
  const app = options.app ?? 'dungeonslash';
  const storage = options.storage ?? defaultStorage();
  const now = options.now ?? (() => Date.now());
  const migrations = options.migrations ?? {};

  const fail = (reason: LoadFailure, message: string): LoadResult<T> => ({ ok: false, reason, message });

  const parse = (text: string): LoadResult<T> => {
    let envelope: SaveEnvelope;
    try {
      envelope = JSON.parse(text) as SaveEnvelope;
    } catch (error) {
      return fail('corrupt', `not JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (typeof envelope !== 'object' || envelope === null || typeof envelope.version !== 'number' || !('data' in envelope)) {
      return fail('corrupt', 'not a save envelope');
    }
    if (envelope.app !== app) return fail('foreign', `save belongs to "${String(envelope.app)}"`);
    if (!Number.isInteger(envelope.version) || envelope.version < 0) return fail('corrupt', `bad version ${envelope.version}`);
    if (envelope.version > options.version) {
      return fail('newer', `save is version ${envelope.version}, this build reads up to ${options.version}`);
    }
    let data = envelope.data;
    for (let v = envelope.version; v < options.version; v++) {
      const migrate = migrations[v];
      if (!migrate) return fail('migration', `no migration from version ${v}`);
      try {
        data = migrate(data);
      } catch (error) {
        return fail('migration', `migration ${v} → ${v + 1} failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    const problems = options.validate?.(data) ?? [];
    if (problems.length) return fail('invalid', problems.join('; '));
    const result: LoadResult<T> = { ok: true, data: data as T, version: options.version, savedAt: Number(envelope.savedAt) || 0 };
    if (envelope.version !== options.version) result.migratedFrom = envelope.version;
    return result;
  };

  const serialize = (data: T): string => {
    const envelope: SaveEnvelope = { app, version: options.version, savedAt: now(), data };
    return JSON.stringify(envelope);
  };

  return {
    key: options.key,
    exists() {
      try {
        return storage.getItem(options.key) !== null;
      } catch {
        return false;
      }
    },
    load() {
      let text: string | null;
      try {
        text = storage.getItem(options.key);
      } catch (error) {
        return fail('storage', error instanceof Error ? error.message : String(error));
      }
      if (text === null) return fail('empty', 'nothing saved');
      const result = parse(text);
      if (!result.ok && (result.reason === 'corrupt' || result.reason === 'invalid' || result.reason === 'migration')) {
        // keep the unreadable save aside instead of letting the next autosave overwrite it
        try {
          storage.setItem(`${options.key}.corrupt`, text);
          storage.removeItem(options.key);
        } catch {
          // nothing more we can do
        }
      }
      return result;
    },
    save(data) {
      try {
        storage.setItem(options.key, serialize(data));
        return true;
      } catch {
        return false;
      }
    },
    clear() {
      try {
        storage.removeItem(options.key);
      } catch {
        // ignore
      }
    },
    serialize,
    parse,
  };
}
