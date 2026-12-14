/**
 * Grid control API — the imperative handle hosts use to drive a DataGrid /
 * DataVisNitroGrid from page code (clear or read the selection, set the sort,
 * save and restore column state, scroll), plus the pure rules behind it.
 */

import type { MultiSortSpec, RowData, TableColumn } from './table/types';

/** One column's layout, as returned by `getColumnState()` (in display order). */
export interface ColumnStateEntry {
  field: string;
  hidden: boolean;
  pinned: boolean;
  /** Width in pixels; absent until the user (or host) sizes the column. */
  width?: number;
}

export interface ApplyColumnStateOptions {
  /**
   * Reorder columns to match `state` (default `true`). Columns missing from
   * `state` keep their current settings and follow the listed ones.
   */
  applyOrder?: boolean;
}

export type ScrollAlign = 'top' | 'center' | 'bottom' | 'nearest';

/** Imperative handle exposed through `ref` on `DataGrid` and `DataVisNitroGrid`. */
export interface DataGridHandle {
  /** Data of every selected row, including rows currently filtered out or not loaded. */
  getSelectedRows(): RowData[];
  /** Select exactly the rows matching `predicate` (replaces the selection). */
  selectRows(predicate: (row: RowData) => boolean): void;
  clearSelection(): void;
  /** Current sort, highest priority first. */
  getSort(): MultiSortSpec;
  /** Replace the sort; an empty list clears it. */
  setSort(sort: MultiSortSpec): void;
  getColumnState(): ColumnStateEntry[];
  applyColumnState(state: ColumnStateEntry[], options?: ApplyColumnStateOptions): void;
  setColumnsVisible(fields: string[], visible: boolean): void;
  /**
   * Fit columns to their rendered content (header included), within each
   * column's min/max width; all visible columns when `fields` is omitted.
   * Plain mode; only rendered rows are measured.
   */
  autoSizeColumns(fields?: string[]): void;
  /** Scroll the row at `index` (position in the current rows) into view, loading more rows if needed. */
  scrollToRow(index: number, align?: ScrollAlign): void;
  /** Reload the data from the source. */
  refresh(): void;
}

/**
 * Merge `incoming` column state into `current`. Listed columns take the given
 * hidden/pinned/width (and, with `applyOrder`, the given order); columns the
 * state doesn't mention keep their settings and follow the listed ones; fields
 * the grid doesn't have are ignored. Pinned columns always come first.
 */
export function mergeColumnState(
  current: ColumnStateEntry[],
  incoming: ColumnStateEntry[],
  { applyOrder = true }: ApplyColumnStateOptions = {},
): ColumnStateEntry[] {
  const known = new Map(current.map((entry) => [entry.field, entry]));
  const updates = new Map(
    incoming.filter((entry) => known.has(entry.field)).map((entry) => [entry.field, entry]),
  );
  const apply = (entry: ColumnStateEntry): ColumnStateEntry => {
    const update = updates.get(entry.field);
    if (!update) return entry;
    const next: ColumnStateEntry = { field: entry.field, hidden: update.hidden, pinned: update.pinned };
    const width = update.width ?? entry.width;
    if (width !== undefined) next.width = width;
    return next;
  };

  const ordered = applyOrder
    ? [
      ...[...updates.keys()].map((field) => known.get(field)!),
      ...current.filter((entry) => !updates.has(entry.field)),
    ]
    : current;
  const merged = ordered.map(apply);
  return [...merged.filter((e) => e.pinned), ...merged.filter((e) => !e.pinned)];
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Generic value order for keys without a column `compare`: empties last, numbers numerically, else text. */
export function compareCellValues(a: unknown, b: unknown): number {
  const emptyA = a == null || a === '';
  const emptyB = b == null || b === '';
  if (emptyA || emptyB) return emptyA === emptyB ? 0 : emptyA ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  return collator.compare(String(a), String(b));
}

/**
 * Re-sort plain rows when any active sort key has a column `compare`
 * (the engine only knows type-based comparators). Returns `null` when no key
 * needs it, so callers keep the engine's order. Stable; directions apply per key.
 */
export function sortRowsWithColumnCompare(
  rows: RowData[],
  sorts: MultiSortSpec,
  columns: TableColumn[],
): RowData[] | null {
  if (sorts.length === 0) return null;
  const byField = new Map(columns.map((column) => [column.field, column]));
  if (!sorts.some((sort) => byField.get(sort.field)?.compare)) return null;

  const keys = sorts.map((sort) => {
    const compare = byField.get(sort.field)?.compare;
    const cmp = compare ?? ((a: RowData, b: RowData) => compareCellValues(a[sort.field], b[sort.field]));
    return { cmp, sign: sort.direction === 'desc' ? -1 : 1 };
  });
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      for (const key of keys) {
        const c = key.cmp(a.row, b.row);
        if (c !== 0) return c * key.sign;
      }
      return a.index - b.index;
    })
    .map(({ row }) => row);
}
