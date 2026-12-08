/**
 * createLocalPerspectiveStore — reference {@link PerspectiveStore} that keeps
 * the current user's perspectives in localStorage (or any Storage-like object).
 *
 * Everything it stores is private to the browser profile; shipped defaults
 * (the `defaults` registration option) are the shared layer, so edits to them
 * become private copy-on-write overrides that "Reset to default" removes. Falls
 * back to memory when storage is unavailable (e.g. blocked in a sandbox).
 */

import type { PerspectiveRecord, PerspectiveStore } from './perspective-store';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

interface GridState {
  records: PerspectiveRecord[];
  current: string | null;
}

export interface LocalPerspectiveStoreOptions {
  /** Storage key holding every grid's perspectives. Defaults to `"mieweb-datavis:perspectives"`. */
  key?: string;
  /** Storage to use; defaults to `window.localStorage`. */
  storage?: StorageLike;
}

function memoryStorage(): StorageLike {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

function defaultStorage(): StorageLike {
  try {
    const storage = window.localStorage;
    storage.getItem('');
    return storage;
  } catch {
    return memoryStorage();
  }
}

export function createLocalPerspectiveStore(options: LocalPerspectiveStoreOptions = {}): PerspectiveStore {
  const key = options.key ?? 'mieweb-datavis:perspectives';
  const storage = options.storage ?? defaultStorage();

  const readAll = (): Record<string, GridState> => {
    try {
      return JSON.parse(storage.getItem(key) ?? '{}') as Record<string, GridState>;
    } catch {
      return {};
    }
  };

  const update = (gridKey: string, change: (state: GridState) => GridState) => {
    const all = readAll();
    all[gridKey] = change(all[gridKey] ?? { records: [], current: null });
    storage.setItem(key, JSON.stringify(all));
  };

  return {
    async list(gridKey) {
      return readAll()[gridKey]?.records ?? [];
    },
    async save(gridKey, record) {
      // Everything stored locally is the user's own; sharing needs a server store.
      const stored: PerspectiveRecord = { ...record, visibility: 'private', updatedAt: new Date().toISOString() };
      update(gridKey, (state) => ({
        ...state,
        records: state.records.some((r) => r.id === stored.id)
          ? state.records.map((r) => (r.id === stored.id ? stored : r))
          : [...state.records, stored],
      }));
      return stored;
    },
    async remove(gridKey, id) {
      update(gridKey, (state) => ({
        records: state.records.filter((r) => r.id !== id),
        current: state.current === id ? null : state.current,
      }));
    },
    async getCurrentId(gridKey) {
      return readAll()[gridKey]?.current ?? null;
    },
    async setCurrentId(gridKey, id) {
      update(gridKey, (state) => ({ ...state, current: id }));
    },
  };
}
