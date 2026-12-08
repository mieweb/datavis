import { describe, it, expect } from 'vitest';
import {
  accessFor,
  applyOperations,
  planDelete,
  planReset,
  planSave,
  planVisibility,
  resolveDefaultId,
  resolvePerspectives,
  stripFilters,
} from './perspective-merge';
import type { DefaultPerspective, PerspectiveRecord } from './perspective-store';

const shipped: DefaultPerspective[] = [
  { id: 'all', name: 'All companies', config: { view: { sort: ['name'] } }, isDefault: true },
];

const records: PerspectiveRecord[] = [
  { id: 'pipeline', name: 'Pipeline', config: { view: { filter: { stage: 'open' } } }, visibility: 'everyone' },
  { id: 'team-west', name: 'West', config: {}, visibility: 'team', teamId: 't1' },
  { id: 'mine', name: 'Mine', config: {}, visibility: 'private' },
];

const newId = () => 'new-id';
const ids = (entries: ReturnType<typeof resolvePerspectives>) => entries.map((e) => e.id);

describe('resolvePerspectives', () => {
  it('lists system defaults first, then everyone, team and private perspectives', () => {
    expect(ids(resolvePerspectives([...records].reverse(), shipped))).toEqual(['all', 'pipeline', 'team-west', 'mine']);
  });

  it('lets a store record customise a shipped default while keeping it a system perspective', () => {
    const custom: PerspectiveRecord = { id: 'all', name: 'All (custom)', config: {}, visibility: 'everyone' };
    const [entry] = resolvePerspectives([custom], shipped);
    expect(entry.record.name).toBe('All (custom)');
    expect(entry.shared?.isSystem).toBe(true);
  });

  it('applies a private override over its shared perspective and keeps one entry', () => {
    const override: PerspectiveRecord = { id: 'o1', name: 'Pipeline', config: { mine: true }, visibility: 'private', overridesId: 'pipeline' };
    const entries = resolvePerspectives([...records, override], shipped);
    const pipeline = entries.find((e) => e.id === 'pipeline')!;
    expect(ids(entries)).toEqual(['all', 'pipeline', 'team-west', 'mine']);
    expect(pipeline.record).toBe(override);
    expect(accessFor(pipeline)).toMatchObject({ isOverridden: true, canReset: true, canRename: false, canDelete: false });
  });

  it('keeps an override whose shared perspective is gone as a private perspective', () => {
    const orphan: PerspectiveRecord = { id: 'o1', name: 'Old', config: {}, visibility: 'private', overridesId: 'deleted' };
    const [entry] = resolvePerspectives([orphan]);
    expect(entry).toMatchObject({ id: 'o1', shared: null, writable: true });
    expect(entry.record.overridesId).toBeUndefined();
  });
});

describe('resolveDefaultId', () => {
  it('prefers the most specific default', () => {
    expect(resolveDefaultId(resolvePerspectives(records, shipped))).toBe('all');
    const withTeamDefault = records.map((r) => (r.id === 'team-west' ? { ...r, isDefault: true } : r));
    expect(resolveDefaultId(resolvePerspectives(withTeamDefault, shipped))).toBe('team-west');
  });
});

describe('planSave', () => {
  const entries = resolvePerspectives(records, shipped);

  it('saves private and new perspectives in place', () => {
    expect(planSave(entries, { id: 'mine', name: 'Renamed', config: { a: 1 } }, { newId })).toEqual([
      { kind: 'save', record: { id: 'mine', name: 'Renamed', config: { a: 1 }, visibility: 'private' } },
    ]);
    expect(planSave(entries, { id: 'fresh', name: 'Fresh', config: {} }, { newId })[0]).toMatchObject({
      kind: 'save', record: { id: 'fresh', visibility: 'private' },
    });
  });

  it('copies on write when the user cannot change a shared perspective', () => {
    expect(planSave(entries, { id: 'pipeline', name: 'Pipeline', config: { changed: true } }, { newId })).toEqual([
      { kind: 'save', record: { id: 'new-id', name: 'Pipeline', config: { changed: true }, visibility: 'private', overridesId: 'pipeline' } },
    ]);
  });

  it('drops the override when the content matches the shared perspective again', () => {
    const override: PerspectiveRecord = { id: 'o1', name: 'Pipeline', config: { x: 1 }, visibility: 'private', overridesId: 'pipeline' };
    const overridden = resolvePerspectives([...records, override], shipped);
    const shared = records[0];
    expect(planSave(overridden, { id: 'pipeline', name: shared.name, config: shared.config }, { newId })).toEqual([
      { kind: 'remove', id: 'o1' },
    ]);
    expect(planSave(entries, { id: 'pipeline', name: shared.name, config: shared.config }, { newId })).toEqual([]);
  });

  it('writes shared perspectives in place for users who may edit them', () => {
    const admin = resolvePerspectives(records, shipped, () => true);
    expect(planSave(admin, { id: 'all', name: 'All companies', config: { b: 2 } }, { newId })[0]).toMatchObject({
      kind: 'save', record: { id: 'all', isSystem: true, visibility: 'everyone', config: { b: 2 } },
    });
  });

  it('strips filter values before saving when persistFilters is false', () => {
    const [op] = planSave(entries, { id: 'mine', name: 'Mine', config: { view: { filter: { ssn: '1' }, sort: [] } } }, { newId, persistFilters: false });
    expect(op).toMatchObject({ kind: 'save', record: { config: { view: { sort: [] } } } });
    expect(stripFilters({ mirage: { filter: 1 }, grid: { filter: 2 } })).toEqual({ mirage: {}, grid: { filter: 2 } });
  });
});

describe('planDelete / planReset / planVisibility', () => {
  const override: PerspectiveRecord = { id: 'o1', name: 'P', config: {}, visibility: 'private', overridesId: 'pipeline' };
  const entries = resolvePerspectives([...records, override], shipped);
  const canShare = () => true;

  it('deletes private perspectives but refuses shared ones the user cannot edit', () => {
    expect(planDelete(entries, 'mine')).toEqual([{ kind: 'remove', id: 'mine' }]);
    expect(planDelete(entries, 'pipeline')).toBeNull();
    expect(planDelete(resolvePerspectives(records, shipped, () => true), 'all')).toBeNull();
  });

  it('resets an override to the shared perspective', () => {
    expect(planReset(entries, 'pipeline')).toEqual([{ kind: 'remove', id: 'o1' }]);
    expect(planReset(entries, 'mine')).toBeNull();
  });

  it('shares only perspectives the user owns or may edit, to allowed audiences', () => {
    expect(planVisibility(entries, 'mine', 'everyone', canShare)).toEqual([
      { kind: 'save', record: { id: 'mine', name: 'Mine', config: {}, visibility: 'everyone' } },
    ]);
    expect(planVisibility(entries, 'mine', 'everyone')).toBeNull();
    expect(planVisibility(entries, 'pipeline', 'private', canShare)).toBeNull();
  });
});

describe('applyOperations', () => {
  it('upserts saved records and drops removed ones', () => {
    const next = applyOperations(records, [
      { kind: 'save', record: { ...records[2], name: 'Changed' } },
      { kind: 'save', record: { id: 'n', name: 'N', config: {}, visibility: 'private' } },
      { kind: 'remove', id: 'team-west' },
    ]);
    expect(next.map((r) => `${r.id}:${r.name}`)).toEqual(['pipeline:Pipeline', 'mine:Changed', 'n:N']);
  });
});
