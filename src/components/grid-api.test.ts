import { describe, it, expect } from 'vitest';
import { compareCellValues, mergeColumnState, sortRowsWithColumnCompare, type ColumnStateEntry } from './grid-api';
import type { TableColumn } from './table/types';

const current: ColumnStateEntry[] = [
  { field: 'name', hidden: false, pinned: false },
  { field: 'domain', hidden: false, pinned: false, width: 120 },
  { field: 'industry', hidden: true, pinned: false },
  { field: 'createdAt', hidden: false, pinned: false },
];

describe('mergeColumnState', () => {
  it('applies a saved state and keeps columns it does not mention after it (e.g. new columns)', () => {
    const saved: ColumnStateEntry[] = [
      { field: 'industry', hidden: false, pinned: false, width: 200 },
      { field: 'name', hidden: false, pinned: false },
      { field: 'removedColumn', hidden: false, pinned: false },
    ];
    expect(mergeColumnState(current, saved)).toEqual([
      { field: 'industry', hidden: false, pinned: false, width: 200 },
      { field: 'name', hidden: false, pinned: false },
      { field: 'domain', hidden: false, pinned: false, width: 120 },
      { field: 'createdAt', hidden: false, pinned: false },
    ]);
  });

  it('keeps the current order without applyOrder, and widths the state leaves out', () => {
    const merged = mergeColumnState(current, [{ field: 'domain', hidden: true, pinned: false }], { applyOrder: false });
    expect(merged.map((e) => e.field)).toEqual(['name', 'domain', 'industry', 'createdAt']);
    expect(merged[1]).toEqual({ field: 'domain', hidden: true, pinned: false, width: 120 });
  });

  it('puts pinned columns first', () => {
    const merged = mergeColumnState(current, [{ field: 'createdAt', hidden: false, pinned: true }], { applyOrder: false });
    expect(merged.map((e) => e.field)).toEqual(['createdAt', 'name', 'domain', 'industry']);
  });
});

describe('sortRowsWithColumnCompare', () => {
  const priority = ['high', 'medium', 'low'];
  const columns: TableColumn[] = [
    { field: 'priority', header: 'Priority', compare: (a, b) => priority.indexOf(String(a.priority)) - priority.indexOf(String(b.priority)) },
    { field: 'name', header: 'Name' },
  ];
  const rows = [
    { name: 'b', priority: 'low' },
    { name: 'a', priority: 'high' },
    { name: 'c', priority: 'low' },
    { name: 'd', priority: 'medium' },
  ];

  it('returns null when no sort key has a custom compare', () => {
    expect(sortRowsWithColumnCompare(rows, [{ field: 'name', direction: 'asc' }], columns)).toBeNull();
    expect(sortRowsWithColumnCompare(rows, [], columns)).toBeNull();
  });

  it('sorts by the custom compare with direction, then by later keys', () => {
    const asc = sortRowsWithColumnCompare(rows, [{ field: 'priority', direction: 'asc' }, { field: 'name', direction: 'desc' }], columns);
    expect(asc?.map((r) => r.name)).toEqual(['a', 'd', 'c', 'b']);
    const desc = sortRowsWithColumnCompare(rows, [{ field: 'priority', direction: 'desc' }], columns);
    expect(desc?.map((r) => r.name)).toEqual(['b', 'c', 'd', 'a']);
  });

  it('orders plain values with empties last and numbers numerically', () => {
    expect([10, null, 9, '', 'item 10', 'item 9'].sort(compareCellValues)).toEqual([9, 10, 'item 9', 'item 10', null, '']);
  });
});
