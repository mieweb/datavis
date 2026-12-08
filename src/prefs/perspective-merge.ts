/**
 * Pure perspective-store logic: merging shared and private records, copy-on-write
 * saves, default resolution, permissions and filter stripping.
 *
 * Kept free of datavis-ace and storage so the rules are unit-testable; the
 * Prefs backend adapter (perspective-store-backend.ts) applies the operations
 * these functions plan.
 */

import type {
  DefaultPerspective,
  PerspectiveAccess,
  PerspectiveConfig,
  PerspectiveRecord,
  PerspectiveVisibility,
} from './perspective-store';

/** A perspective as DataVis shows it: one entry per shared perspective, with any private override applied. */
export interface ResolvedPerspective {
  /** Id DataVis uses (the shared record's id when overridden). */
  id: string;
  /** Effective record: the user's override when present, else the record itself. */
  record: PerspectiveRecord;
  /** The shared (team/everyone/system) record, or null for private perspectives. */
  shared: PerspectiveRecord | null;
  /** The user's private copy-on-write edit of `shared`, if any. */
  override: PerspectiveRecord | null;
  /** May the user change this perspective in place (always true for private ones). */
  writable: boolean;
}

export type StoreOperation =
  | { kind: 'save'; record: PerspectiveRecord }
  | { kind: 'remove'; id: string };

/** Prefs module configs that carry a `filter` (datavis-ace "view" and "mirage" modules). */
const FILTER_MODULES = ['view', 'mirage'];

const SHAREABLE: Exclude<PerspectiveVisibility, 'private'>[] = ['team', 'everyone'];

const VISIBILITY_RANK: Record<PerspectiveVisibility, number> = { everyone: 1, team: 2, private: 3 };

export function isShared(record: PerspectiveRecord): boolean {
  return Boolean(record.isSystem) || record.visibility !== 'private';
}

/** Deterministic JSON with sorted object keys, for key-order-independent comparison. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .filter((key) => obj[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(obj[key])}`)
    .join(',')}}`;
}

function cloneConfig(config: PerspectiveConfig | undefined): PerspectiveConfig {
  return config ? (JSON.parse(JSON.stringify(config)) as PerspectiveConfig) : {};
}

/** A copy of `config` without filter values (see `persistFilters`). */
export function stripFilters(config: PerspectiveConfig | undefined): PerspectiveConfig {
  const copy = cloneConfig(config);
  for (const moduleName of FILTER_MODULES) {
    const moduleConfig = copy[moduleName];
    if (moduleConfig && typeof moduleConfig === 'object' && 'filter' in moduleConfig) {
      delete (moduleConfig as Record<string, unknown>).filter;
    }
  }
  return copy;
}

function systemRecord(perspective: DefaultPerspective): PerspectiveRecord {
  return {
    id: perspective.id,
    name: perspective.name,
    config: cloneConfig(perspective.config),
    visibility: 'everyone',
    isSystem: true,
    isDefault: perspective.isDefault,
  };
}

function rank(record: PerspectiveRecord): number {
  return record.isSystem ? 0 : VISIBILITY_RANK[record.visibility] ?? VISIBILITY_RANK.private;
}

/**
 * Merge shipped defaults and store records into the list DataVis shows:
 * system defaults first, then everyone, team and private perspectives. A store
 * record with a default's id replaces it (an admin customisation); a private
 * record with `overridesId` is applied over its shared perspective; an override
 * whose shared perspective is gone shows as a plain private perspective.
 */
export function resolvePerspectives(
  records: PerspectiveRecord[],
  defaults: DefaultPerspective[] = [],
  canWrite: (record: PerspectiveRecord) => boolean = () => false,
): ResolvedPerspective[] {
  const byId = new Map<string, PerspectiveRecord>();
  for (const perspective of defaults) byId.set(perspective.id, systemRecord(perspective));

  const overrides = new Map<string, PerspectiveRecord>();
  const overrideRecords: PerspectiveRecord[] = [];
  for (const record of records) {
    if (record.overridesId) {
      overrideRecords.push(record);
      continue;
    }
    const shipped = byId.get(record.id);
    byId.set(record.id, shipped?.isSystem ? { ...record, isSystem: true } : record);
  }
  for (const record of overrideRecords) {
    const base = byId.get(record.overridesId!);
    if (!base || !isShared(base)) {
      const standalone = { ...record };
      delete standalone.overridesId;
      byId.set(record.id, standalone);
      continue;
    }
    const existing = overrides.get(base.id);
    if (!existing || (record.updatedAt ?? '') > (existing.updatedAt ?? '')) overrides.set(base.id, record);
  }

  const entries = [...byId.values()].map((record): ResolvedPerspective => {
    if (!isShared(record)) {
      return { id: record.id, record, shared: null, override: null, writable: true };
    }
    const override = overrides.get(record.id) ?? null;
    return {
      id: record.id,
      record: override ?? record,
      shared: record,
      override,
      writable: canWrite(record),
    };
  });

  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => rank(a.entry.shared ?? a.entry.record) - rank(b.entry.shared ?? b.entry.record) || a.index - b.index)
    .map(({ entry }) => entry);
}

/** Id of the most specific `isDefault` perspective (private, then team, everyone, system), or null. */
export function resolveDefaultId(entries: ResolvedPerspective[]): string | null {
  let best: { id: string; rank: number } | null = null;
  for (const entry of entries) {
    const source = entry.shared ?? entry.record;
    if (!source.isDefault) continue;
    // Higher rank = more specific audience (system 0 … private 3).
    if (!best || rank(source) > best.rank) best = { id: entry.id, rank: rank(source) };
  }
  return best?.id ?? null;
}

/** What the user may do with a perspective. */
export function accessFor(
  entry: ResolvedPerspective,
  canShare: (visibility: Exclude<PerspectiveVisibility, 'private'>) => boolean = () => false,
): PerspectiveAccess {
  const source = entry.shared ?? entry.record;
  const isSystem = Boolean(source.isSystem);
  const editable = entry.writable && !isSystem;
  const audiences = SHAREABLE.filter((visibility) => canShare(visibility));
  return {
    visibility: source.visibility,
    isSystem,
    isDefault: Boolean(source.isDefault),
    isOverridden: Boolean(entry.override),
    canRename: editable,
    canDelete: editable,
    canReset: Boolean(entry.override),
    shareableVisibilities: editable && audiences.length > 0 ? ['private', ...audiences] : [],
  };
}

export interface SaveInput {
  id: string;
  name: string;
  config: PerspectiveConfig;
}

export interface SaveOptions {
  persistFilters?: boolean;
  /** Id for a new override record. */
  newId: () => string;
}

/**
 * Plan the store writes for saving a perspective. Private and writable shared
 * perspectives are saved in place; other shared perspectives get a private
 * copy-on-write override, and saving content identical to the shared version
 * drops the override instead.
 */
export function planSave(entries: ResolvedPerspective[], input: SaveInput, options: SaveOptions): StoreOperation[] {
  const persistFilters = options.persistFilters !== false;
  const prepare = (config: PerspectiveConfig) => (persistFilters ? cloneConfig(config) : stripFilters(config));
  const config = prepare(input.config);
  const entry = entries.find((e) => e.id === input.id);

  if (!entry) {
    return [{ kind: 'save', record: { id: input.id, name: input.name, config, visibility: 'private' } }];
  }
  if (!entry.shared) {
    return [{ kind: 'save', record: { ...entry.record, name: input.name, config } }];
  }
  if (entry.writable) {
    return [{ kind: 'save', record: { ...entry.shared, name: input.name, config } }];
  }

  const base = entry.shared;
  const unchanged = base.name === input.name && stableStringify(prepare(base.config)) === stableStringify(config);
  if (unchanged) {
    return entry.override ? [{ kind: 'remove', id: entry.override.id }] : [];
  }
  return [{
    kind: 'save',
    record: {
      ...(entry.override ?? {}),
      id: entry.override?.id ?? options.newId(),
      name: input.name,
      config,
      visibility: 'private',
      overridesId: base.id,
    },
  }];
}

/** Store writes for deleting a perspective, or null when the user may not delete it. */
export function planDelete(entries: ResolvedPerspective[], id: string): StoreOperation[] | null {
  const entry = entries.find((e) => e.id === id);
  if (!entry) return [];
  if (!entry.shared) return [{ kind: 'remove', id: entry.record.id }];
  if (!entry.writable || entry.shared.isSystem) return null;
  const operations: StoreOperation[] = [{ kind: 'remove', id: entry.shared.id }];
  if (entry.override) operations.push({ kind: 'remove', id: entry.override.id });
  return operations;
}

/** Store writes for "Reset to default", or null when there is no override. */
export function planReset(entries: ResolvedPerspective[], id: string): StoreOperation[] | null {
  const entry = entries.find((e) => e.id === id);
  return entry?.override ? [{ kind: 'remove', id: entry.override.id }] : null;
}

/** Store writes for moving a perspective to another audience, or null when not allowed. */
export function planVisibility(
  entries: ResolvedPerspective[],
  id: string,
  visibility: PerspectiveVisibility,
  canShare?: (visibility: Exclude<PerspectiveVisibility, 'private'>) => boolean,
): StoreOperation[] | null {
  const entry = entries.find((e) => e.id === id);
  if (!entry || !accessFor(entry, canShare).shareableVisibilities.includes(visibility)) return null;
  const record = entry.shared ?? entry.record;
  if (record.visibility === visibility) return [];
  const { teamId, ...rest } = record;
  return [{ kind: 'save', record: { ...rest, visibility, ...(visibility === 'team' && teamId ? { teamId } : {}) } }];
}

/** Apply store operations (with the records the store returned) to a raw record list. */
export function applyOperations(records: PerspectiveRecord[], applied: Array<StoreOperation>): PerspectiveRecord[] {
  let next = records;
  for (const operation of applied) {
    if (operation.kind === 'remove') {
      next = next.filter((record) => record.id !== operation.id);
    } else {
      const index = next.findIndex((record) => record.id === operation.record.id);
      next = index === -1
        ? [...next, operation.record]
        : next.map((record, i) => (i === index ? operation.record : record));
    }
  }
  return next;
}
