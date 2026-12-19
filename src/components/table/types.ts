/**
 * Table renderer types — shared type definitions for all table sub-renderers.
 *
 * Models the column configuration, sorting, cell rendering, and selection
 * concepts used by the wcdatavis table renderer.
 */

import type React from 'react';
import type { DateFormatPreset } from './format-cell';

// ───────────────────────────────────────────────────────────
// Column configuration
// ───────────────────────────────────────────────────────────

/** Column definition for the table renderer */
export interface TableColumn {
  /** Internal field name (key in row data) */
  field: string;
  /** Display header text */
  header: string;
  /** Column width in pixels (user-resized or from colConfig) */
  width?: number;
  /** Minimum width in pixels */
  minWidth?: number;
  /** Maximum width in pixels */
  maxWidth?: number;
  /** Whether the column is currently visible */
  visible?: boolean;
  /** Whether the column is pinned (frozen) */
  pinned?: boolean;
  /** Text alignment override */
  align?: 'left' | 'center' | 'right';
  /** Custom CSS class for cells in this column */
  className?: string;
  /** Whether this column allows HTML rendering */
  allowHtml?: boolean;
  /** Field type info for formatting */
  typeInfo?: {
    type: string;
    format?: string | Record<string, unknown>;
    internalType?: string;
  };
  /** Whether this column is sortable */
  sortable?: boolean;
  /** Whether this column is filterable */
  filterable?: boolean;
  /** Whether this column is resizable */
  resizable?: boolean;
  /** Whether this column is reorderable */
  reorderable?: boolean;
  /** Searchable display text for custom-rendered cells. */
  getSearchText?: (value: unknown, row: RowData, column: TableColumn) => string;
  /**
   * Renders this column's cells, ahead of the grid-level `formatCell`.
   * Returning `undefined` falls back to `formatCell`, then the default cell.
   */
  renderCell?: CellFormatter;
  /**
   * Hover/focus tooltip for this column's cells (plain table). Strings show in
   * the @mieweb/ui Tooltip bubble; elements render without the bubble so they
   * can draw their own card. Return `null`, `undefined` or `''` for no tooltip.
   */
  tooltip?: (value: unknown, row: RowData, column: TableColumn) => React.ReactNode;
  /**
   * Header content in place of the `header` text (plain table), e.g. an icon
   * and label. Sorting, filtering, resizing and the column menu are kept, and
   * `header` still names the column for assistive technology.
   */
  renderHeader?: (column: TableColumn) => React.ReactNode;
  /** Help text for the column, shown as a header tooltip and announced with the header (plain table). */
  description?: string;
  /** Whether cells can be edited in place (plain table); a function decides per row. */
  editable?: boolean | ((row: RowData) => boolean);
  /** Editor for this column's cells: a built-in kind (default `'text'`) or a component. */
  editor?: BuiltInCellEditor | CellEditorComponent;
  /** Extra props for the editor, e.g. `{ options }` for `'select'` (like AG Grid's cellEditorParams). */
  editorParams?: Record<string, unknown>;
  /** Show the editor in a popup over the cell instead of inside it (like AG Grid's cellEditorPopup). */
  editorPopup?: boolean;
  /** Check an edited value before it is saved; return a message to keep the editor open. */
  validate?: (value: unknown, row: RowData) => string | null | undefined;
  /**
   * Custom sort order for this column, comparing whole rows (negative when
   * `a` sorts first in ascending order). Applies to client-side plain data;
   * the sort direction is applied on top.
   */
  compare?: (a: RowData, b: RowData) => number;
}

// ───────────────────────────────────────────────────────────
// Sort
// ───────────────────────────────────────────────────────────

/** Sort direction */
export type SortDirection = 'asc' | 'desc';

/** Active sort spec for a single column */
export interface SortSpec {
  field: string;
  direction: SortDirection;
}

/**
 * Multi-column sort: an ordered list of single-column sort specs in priority
 * order. The first entry is the primary sort key, the second breaks ties
 * within equal primary values, and so on.
 */
export type MultiSortSpec = SortSpec[];

/**
 * Find the active sort entry for a field within a multi-column sort list.
 * Returns the column's direction and its zero-based priority index, or null
 * when the field is not part of the current sort.
 */
export function findSort(
  sorts: MultiSortSpec | null | undefined,
  field: string,
): { direction: SortDirection; index: number } | null {
  if (!sorts) return null;
  const index = sorts.findIndex((s) => s.field === field);
  return index < 0 ? null : { direction: sorts[index].direction, index };
}

// ───────────────────────────────────────────────────────────
// Row data
// ───────────────────────────────────────────────────────────

/** A single row of data — key-value map */
export type RowData = Record<string, unknown>;

/** Row with row-number metadata */
export interface TableRow {
  /** Original row index in the dataset */
  rowNum: number;
  /** Row ID (if available) */
  rowId?: string;
  /** The data values */
  data: RowData;
}

// ───────────────────────────────────────────────────────────
// Selection
// ───────────────────────────────────────────────────────────

/** Row selection state */
export interface SelectionState {
  /** Set of selected row numbers */
  selectedRows: Set<number>;
  /** Currently active (focused) row number */
  activeRow: number | null;
  /** Currently focused column field */
  activeColumn: string | null;
}

// ───────────────────────────────────────────────────────────
// Context menu
// ───────────────────────────────────────────────────────────

/** Context menu item */
export interface ContextMenuItem {
  /** Display label */
  label: string;
  /** Icon (React node or string) */
  icon?: React.ReactNode;
  /** Optional keyboard shortcut display */
  shortcut?: string;
  /** Whether item is disabled */
  disabled?: boolean;
  /** Whether this is a separator */
  separator?: boolean;
  /** Whether this item is currently "checked" / active */
  checked?: boolean;
  /** Nested submenu items */
  children?: ContextMenuItem[];
  /** Action callback */
  onClick?: () => void;
}

// ───────────────────────────────────────────────────────────
// Group / Pivot metadata
// ───────────────────────────────────────────────────────────

/** Group row metadata — used by group-detail and group-summary renderers */
export interface GroupMeta {
  /** Group field values */
  groupValues: Record<string, unknown>;
  /** Number of rows in this group */
  count: number;
  /** Whether this group is expanded (detail mode) */
  expanded: boolean;
  /** Group depth level (0-based) */
  level: number;
  /** Aggregate values for this group */
  aggregates?: Record<string, unknown>;
}

/** Field values identifying the source rows for an aggregate cell. */
export type AggregateCellFilters = Record<string, unknown>;

/** Pivot column header — includes row/col val combination */
export interface PivotHeader {
  /** Column value (top-level) */
  colVal: unknown;
  /** Aggregate function name */
  aggFn: string;
  /** Display header */
  header: string;
  /** Original field */
  field: string;
}

// ───────────────────────────────────────────────────────────
// Table features (from GridTableDef.features)
// ───────────────────────────────────────────────────────────

/** Feature flags controlling table behavior */
export interface TableFeatures {
  /** Enable column resizing */
  columnResize?: boolean;
  /** Enable column reordering (DnD) */
  columnReorder?: boolean;
  /** Enable sticky headers */
  stickyHeaders?: boolean;
  /**
   * Enable row selection.
   * - `true` — click selects a row, Shift+click extends the selection
   * - `'checkbox'` — adds a leading checkbox column with a tri-state
   *   select-all header checkbox (applies to the currently filtered rows)
   */
  rowSelection?: boolean | 'checkbox';
  /** Enable context menu on column headers */
  headerContextMenu?: boolean;
  /** Enable zebra striping */
  zebraStripe?: boolean;
  /**
   * Enable WAI-ARIA grid keyboard navigation (default on): the table is one
   * Tab stop and arrow keys, Home/End, PageUp/PageDown move cell focus.
   * See useGridNavigation for the full key map.
   */
  keyboardNav?: boolean;
  /** Enable drill-down on double-click */
  drillDown?: boolean;
  /** Enable show-more / limit */
  showMore?: boolean;
  /** Row mode — wrapped or clipped */
  rowMode?: 'wrapped' | 'clipped';
  /**
   * Copy with Ctrl/Cmd+C (default on, plain table): the focused cell, or the
   * selected rows when the cell's row is part of a multi-row or checkbox
   * selection. Copies tab-separated text.
   */
  clipboard?: boolean;
  /**
   * Right-click (or Shift+F10) menu on rows, with Copy and Copy with headers
   * (plain table). On by default when `getRowContextMenuItems` is given.
   */
  rowContextMenu?: boolean;
  /** What starts editing an editable cell with the mouse (default `'doubleClick'`). */
  editTrigger?: 'click' | 'doubleClick';
  /**
   * Render only the plain table's rows in or near the viewport (row
   * virtualization), instead of adding rows in "Show More" batches.
   * `'auto'` (default) virtualizes when there are more rows than one batch
   * (`limit.limit`, 100 by default); `false` keeps "Show More".
   */
  virtualize?: boolean | 'auto';
  /**
   * With virtualized rows that are clipped to one line (`rowMode:
   * 'clipped'`), render only the columns in or near the horizontal
   * viewport. On by default; `false` renders every column.
   */
  virtualizeColumns?: boolean;
}

/** Scrolls a virtualized table's `index`-th row into view. */
export type RowScroller = (index: number, align: 'start' | 'center' | 'end' | 'auto') => void;

// ───────────────────────────────────────────────────────────
// Cell formatter
// ───────────────────────────────────────────────────────────

/**
 * Cell formatter function — returns React node. Returning `undefined` keeps
 * the default rendering for that cell.
 */
export type CellFormatter = (
  value: unknown,
  row: RowData,
  column: TableColumn,
) => React.ReactNode;

// ───────────────────────────────────────────────────────────
// Cell editing
// ───────────────────────────────────────────────────────────

/** Editors DataVis provides; `select` takes `options` (and `multiple`) in `editorParams`. */
export type BuiltInCellEditor = 'text' | 'number' | 'textarea' | 'select' | 'checkbox' | 'date';

/**
 * Props for a cell editor component. They mirror AG Grid's React cell editor
 * props (`value`, `onValueChange`, `stopEditing`, `eventKey`), so existing
 * editors port with little change; `editorParams` are spread in as well.
 */
export interface CellEditorProps {
  /** The cell's value when editing started. */
  value: unknown;
  row: RowData;
  column: TableColumn;
  /** Report the edited value; the latest one is saved on commit. */
  onValueChange: (value: unknown) => void;
  /** Finish editing: save the reported value, or discard it with `cancel`. */
  stopEditing: (cancel?: boolean) => void;
  /** The printable key that started the edit, if typing started it. */
  eventKey?: string | null;
  /** Validation message from the last attempt to save. */
  error?: string;
  /** Accessible name for the editor's input. */
  'aria-label': string;
  [param: string]: unknown;
}

export type CellEditorComponent = React.ComponentType<CellEditorProps>;

/** An edit to save, passed to `onCellEdit`. */
export interface CellEditChange {
  row: TableRow;
  column: TableColumn;
  field: string;
  oldValue: unknown;
  newValue: unknown;
}

/** What a row context menu is opened on. */
export interface RowContextMenuContext {
  row: TableRow;
  /** The cell's column; absent for the checkbox or detail-toggle cell. */
  column?: TableColumn;
  /** The rows a Copy from this row acts on: the selection, or just this row. */
  copyRows: TableRow[];
  /** The built-in items (Copy, Copy with headers), to place among your own. */
  defaultItems: ContextMenuItem[];
}

/** What the table knows when it has no rows to show. */
export interface EmptyStateContext {
  /** Filters or the global search are narrowing the rows. */
  filtered: boolean;
}

/** Content shown in place of the rows when there are none (plain table). */
export type EmptyStateContent =
  | React.ReactNode
  | ((context: EmptyStateContext) => React.ReactNode);

// ───────────────────────────────────────────────────────────
// Table renderer props (base)
// ───────────────────────────────────────────────────────────

/** Base props shared by all table sub-renderers */
export interface BaseTableProps {
  /** Column definitions */
  columns: TableColumn[];
  /** Row data */
  rows: TableRow[];
  /** Active multi-column sort, in priority order (empty/null when unsorted) */
  sorts?: MultiSortSpec | null;
  /** Feature flags */
  features?: TableFeatures;
  /** Total number of rows (before limit, for "showing X of Y") */
  totalRows?: number;
  /** Limit configuration */
  limit?: { limit: number; autoShowMore?: boolean };
  /** Custom cell formatter (overrides default; `undefined` keeps the default) */
  formatCell?: CellFormatter;
  /** Extra class names for a data row (e.g. a status border). */
  getRowClassName?: (row: TableRow) => string | undefined;
  /** Inline style for a data row. */
  getRowStyle?: (row: TableRow) => React.CSSProperties | undefined;
  /** Replaces the "No data to display" message (plain table). */
  emptyState?: EmptyStateContent;
  /** Whether filters or the global search are narrowing the rows (set by DataGrid). */
  filtered?: boolean;
  /**
   * Items for the row context menu (plain table). Return `null` or `[]` to
   * keep the browser's menu for that row.
   */
  getRowContextMenuItems?: (context: RowContextMenuContext) => ContextMenuItem[] | null | undefined;
  /**
   * The selected rows in display order, including rows not rendered yet
   * (set by DataGrid; the table falls back to its own rows).
   */
  resolveSelectedRows?: (ids: ReadonlySet<number>) => TableRow[];
  /**
   * Save an edited cell (plain table). While a returned promise is pending the
   * cell shows the new value; if it rejects the cell reverts and shows the error.
   */
  onCellEdit?: (change: CellEditChange) => void | Promise<void>;
  /** Per-column date display formats. */
  dateFormats?: Record<string, DateFormatPreset>;
  /** Update a column's date display format. */
  onDateFormatChange?: (field: string, preset: DateFormatPreset) => void;
  /** Applied plain-mode visual search query. */
  globalSearchQuery?: string;
  /** When provided, each row gets a disclosure toggle that expands a
      full-width detail row rendered by this callback (plain mode only). */
  renderDetailRow?: (row: TableRow) => React.ReactNode;
  /** Expand (true) or collapse (false) all detail rows. Changing the value
      overrides individual toggles; leave undefined for per-row control only. */
  detailRowsExpanded?: boolean;

  /** Overall aggregate totals — rendered as a sticky footer row */
  aggregates?: Record<string, unknown>;
  /** Map of aggregate function internal names to display labels */
  aggFnLabels?: Record<string, string>;
  /** Whether to show the "Showing N rows" count in the footer. Defaults to true. */
  showRowCount?: boolean;
  /** Seed the row selection on mount (stable row ids) — lets a lifted
      selection survive renderer remounts (e.g. group/pivot round trips) */
  initialSelectedRows?: Set<number>;
  /**
   * Controlled selection (stable row ids). When it changes to a different set
   * the table adopts it and reports it through `onSelectionChange`, so a
   * host can clear or set the selection from outside.
   */
  selectedRows?: ReadonlySet<number>;

  // ── Callbacks ──
  /** Sort requested on a column. When `additive` is true (e.g. shift-click), the column is added to / updated within the existing multi-column sort; otherwise it replaces the current sort. */
  onSort?: (field: string, direction: SortDirection, additive?: boolean) => void;
  /** Row clicked */
  onRowClick?: (row: TableRow, event: React.MouseEvent) => void;
  /** Row double-clicked (drill-down) */
  onRowDoubleClick?: (row: TableRow, event: React.MouseEvent) => void;
  /** Aggregate cell double-clicked with the coordinates of its source rows */
  onAggregateCellDoubleClick?: (filters: AggregateCellFilters, event: React.MouseEvent) => void;
  /** Column resized */
  onColumnResize?: (field: string, width: number) => void;
  /** Columns reordered */
  onColumnReorder?: (fromIndex: number, toIndex: number) => void;
  /** Context menu requested on column header */
  onHeaderContextMenu?: (field: string, event: React.MouseEvent) => void;
  /** Show more rows requested */
  onShowMore?: () => void;
  /** Show all rows requested */
  onShowAll?: () => void;
  /**
   * @internal Set by a virtualized table so the grid's `scrollToRow` can
   * reach rows it hasn't rendered.
   */
  rowScrollerRef?: React.MutableRefObject<RowScroller | null>;
  /**
   * @internal Set by a table that renders only some columns: runs `measure`
   * while every column is rendered, so the grid's `autoSizeColumns` can
   * measure the columns scrolled out of view.
   */
  allColumnsRef?: React.MutableRefObject<((measure: () => void) => void) | null>;
  /** Selection changed */
  onSelectionChange?: (selection: SelectionState) => void;
  /** Custom className */
  className?: string;
}
