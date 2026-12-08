/**
 * In-memory "server" perspective store for the E2E harness (`?prefs=store`).
 *
 * Simulates a shared backend: perspectives shared with everyone or a team,
 * plus each user's private ones, with an `admin` role that may edit shared
 * perspectives in place and share with everyone. State lives in
 * sessionStorage so specs can reload the page, and is exposed as
 * `window.__perspectiveServer` for assertions.
 */

import type { PerspectiveRecord, PerspectiveStore } from '../prefs/perspective-store';

export type HarnessRole = 'user' | 'admin';

interface ServerState {
  records: PerspectiveRecord[];
  current: Record<string, string>;
}

const STORAGE_KEY = 'e2e:perspective-server';

const SEED: PerspectiveRecord[] = [
  { id: 'team-finance', name: 'Finance team', config: {}, visibility: 'team', teamId: 'finance', ownerId: 'admin' },
];

declare global {
  interface Window {
    __perspectiveServer?: {
      records: () => PerspectiveRecord[];
      reset: () => void;
    };
  }
}

function read(): ServerState {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    if (stored) return JSON.parse(stored) as ServerState;
  } catch {
    // fall through to the seed
  }
  return { records: SEED, current: {} };
}

function write(state: ServerState) {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function createHarnessPerspectiveStore(role: HarnessRole): PerspectiveStore {
  const me = role;
  const visibleTo = (record: PerspectiveRecord) => record.visibility !== 'private' || record.ownerId === me;

  window.__perspectiveServer = {
    records: () => read().records,
    reset: () => sessionStorage.removeItem(STORAGE_KEY),
  };

  return {
    async list() {
      return read().records.filter(visibleTo);
    },
    async save(_gridKey, record) {
      const state = read();
      const existing = state.records.find((r) => r.id === record.id);
      const stored: PerspectiveRecord = {
        ...record,
        ownerId: existing?.ownerId ?? record.ownerId ?? me,
        teamId: record.visibility === 'team' ? record.teamId ?? 'finance' : undefined,
        updatedAt: new Date().toISOString(),
      };
      write({
        ...state,
        records: existing
          ? state.records.map((r) => (r.id === stored.id ? stored : r))
          : [...state.records, stored],
      });
      return stored;
    },
    async remove(_gridKey, id) {
      const state = read();
      write({ ...state, records: state.records.filter((r) => r.id !== id) });
    },
    async getCurrentId() {
      return read().current[me] ?? null;
    },
    async setCurrentId(_gridKey, id) {
      const state = read();
      write({ ...state, current: { ...state.current, [me]: id } });
    },
    canWrite: (record) => role === 'admin' || record.ownerId === me,
    canShare: (visibility) => role === 'admin' || visibility === 'team',
  };
}
