/**
 * PlainTable — React table renderer for flat (non-grouped, non-pivot) data.
 *
 * Replaces the legacy `GridTablePlain` (1380 lines of jQuery DOM) with a
 * React component using @mieweb/ui patterns and Tailwind CSS.
 *
 * Features:
 * - Column resize (CSS-based mouse drag)
 * - Column reorder (@dnd-kit/sortable)
 * - Sticky headers (CSS sticky)
 * - Context menu on right-click
 * - Sort icons + click-to-sort
 * - Keyboard grid navigation (see useGridNavigation)
 * - Row selection (click, shift-click)
 * - Row virtualization, or show more / limit
 * - Zebra striping
 * - Wrapped vs clipped row mode
 */

import { useState, useCallback, useMemo, useRef, useEffect, useLayoutEffect, useId, Fragment } from 'react';
import { Button } from '@mieweb/ui/components/Button';
import { Checkbox } from '@mieweb/ui/components/Checkbox';

import type {
  BaseTableProps,
  TableColumn,
  TableRow,
  SelectionState,
  SortDirection,
  ContextMenuItem,
} from './types';
import { findSort } from './types';
import { useRowSelection } from './useRowSelection';
import { useColumnResize } from './useColumnResize';
import {
  GRID_FILTER_TRIGGER_ATTR,
  GRID_SPACER_ATTR,
  keyToMove,
  updateScrollMargins,
  useGridNavigation,
} from './useGridNavigation';
import { useRowVirtualizer } from './useRowVirtualizer';
import { useIsConstrained } from './useAutoHeight';
import { HeaderContextMenu } from './HeaderContextMenu';
import { useFilterContext } from '../filters/FilterContext';
import { HeaderFilterDropdown } from '../filters/HeaderFilterDropdown';
import { useColumnConfig } from './ColumnConfigContext';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../i18n';
import { Filter } from 'lucide-react';
import { CalendarIcon, ChevronGlyphIcon, DisclosureGlyphIcon, IconButton, SearchIcon, TableActionButton } from '../ui';
import { SortIndicator } from './SortIndicator';
import { customCellContent, formatCellValue, formatAggregateNumber, DATE_FORMAT_PRESETS, type DateFormatPreset } from './format-cell';
import { CellTooltipLayer, type CellTooltipController } from './CellTooltipLayer';
import { clampColumnWidth, measureColumnWidth } from './column-autosize';
import { CellEditorHost, isCellEditable, useCellEditing } from './useCellEditing';
import { COLUMN_DRAG_MIME } from '../controls/column-drag';
import { cellCopyText, copyToClipboard, rowsToTsv } from '../export-utils';
import { cellMatchesGlobalSearch, splitHighlightedText } from '../global-search/search-utils';

// ───────────────────────────────────────────────────────────
// Sort icon
// ───────────────────────────────────────────────────────────

/** Small funnel icon — filled when filter is active */
function FilterIcon({ active }: { active?: boolean }) {
  return (
    <Filter
      className={`w-3 h-3 flex-shrink-0 ${
        active ? 'text-primary-500 dark:text-primary-400' : 'text-muted-foreground hover:text-foreground'
      }`}
      fill={active ? 'currentColor' : 'none'}
      aria-hidden="true"
    />
  );
}

// ───────────────────────────────────────────────────────────
// Header Cell (native HTML5 drag)
// ───────────────────────────────────────────────────────────

/** Which side of a target header the dragged column would be inserted */
type InsertSide = 'before' | 'after';

/** Pixels per ArrowLeft/ArrowRight press on a focused resize handle */
const RESIZE_STEP = 10;

interface HeaderCellProps {
  column: TableColumn;
  sortDir?: SortDirection;
  /** Zero-based priority index within the multi-column sort (0 = primary) */
  sortIndex?: number;
  /** Total number of active sort columns */
  sortCount?: number;
  resizable: boolean;
  filterActive?: boolean;
  /** Sticky pin style for pinned columns (position, left, zIndex) */
  pinStyle?: React.CSSProperties;
  /** Whether this is the last pinned column (shows separator shadow) */
  isLastPinned?: boolean;
  onFilterClick?: () => void;
  onSort?: (field: string, direction: SortDirection, additive?: boolean) => void;
  onResizeStart?: (
    field: string,
    width: number,
    event: React.MouseEvent,
  ) => void;
  /** Set the column width directly (keyboard resizing) */
  onResize?: (field: string, width: number) => void;
  /** Fit the column to its content (double-click on the resize handle) */
  onAutoSize?: (field: string) => void;
  onContextMenu?: (field: string, event: React.MouseEvent) => void;
  /** Which side to show the insertion indicator on, if any */
  insertIndicator?: InsertSide | null;
  onHeaderDragStart?: (field: string, e: React.DragEvent) => void;
  onHeaderDragOver?: (field: string, e: React.DragEvent) => void;
  onHeaderDragLeave?: (e: React.DragEvent) => void;
  onHeaderDrop?: (field: string, e: React.DragEvent) => void;
  onHeaderDragEnd?: () => void;
}

function HeaderCell({
  column,
  sortDir,
  sortIndex,
  sortCount,
  resizable,
  filterActive,
  pinStyle,
  isLastPinned,
  onFilterClick,
  onSort,
  onResizeStart,
  onResize,
  onAutoSize,
  onContextMenu,
  insertIndicator,
  onHeaderDragStart,
  onHeaderDragOver,
  onHeaderDragLeave,
  onHeaderDrop,
  onHeaderDragEnd,
}: HeaderCellProps) {
  const { t } = useTranslation();
  const thRef = useRef<HTMLTableCellElement>(null);
  const filterCtx = useFilterContext();
  const descriptionId = useId();

  const style: React.CSSProperties = {
    width: column.width,
    minWidth: column.minWidth ?? 50,
    maxWidth: column.maxWidth,
    ...pinStyle,
    // Pinned header cells are sticky in both axes — boost z above the sticky thead (z-10)
    ...(pinStyle ? { zIndex: 20 + (pinStyle.zIndex as number) } : {}),
  };

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      if (!column.sortable && column.sortable !== undefined) return;
      const nextDir: SortDirection = sortDir === 'asc' ? 'desc' : 'asc';
      // Shift-click adds the column to the existing multi-column sort.
      onSort?.(column.field, nextDir, e.shiftKey);
    },
    [column.field, column.sortable, sortDir, onSort],
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      onContextMenu?.(column.field, e);
    },
    [column.field, onContextMenu],
  );

  return (
    <th
      ref={thRef}
      style={style}
      draggable
      onDragStart={(e) => onHeaderDragStart?.(column.field, e)}
      onDragOver={(e) => onHeaderDragOver?.(column.field, e)}
      onDragLeave={(e) => onHeaderDragLeave?.(e)}
      onDrop={(e) => onHeaderDrop?.(column.field, e)}
      onDragEnd={() => onHeaderDragEnd?.()}
      className={`wcdv-th relative select-none border-b border-r border-border bg-muted px-2 py-1 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground cursor-grab active:cursor-grabbing${isLastPinned ? ' wcdv-pin-separator' : ''}`}
      scope="col"
      data-field={column.field}
      // Name the header by its column only; the sort/filter controls inside
      // would otherwise be folded into every announcement of the column.
      aria-label={column.header}
      aria-describedby={column.description ? descriptionId : undefined}
      aria-sort={
        sortDir === 'asc'
          ? 'ascending'
          : sortDir === 'desc'
          ? 'descending'
          : 'none'
      }
      onContextMenu={handleContextMenu}
    >
      {/* Insertion indicator — left edge */}
      {insertIndicator === 'before' && (
        <div className="absolute left-0 top-0 bottom-0 w-0.5 bg-primary-500 dark:bg-primary-400 z-20" />
      )}
      {/* Insertion indicator — right edge */}
      {insertIndicator === 'after' && (
        <div className="absolute right-0 top-0 bottom-0 w-0.5 bg-primary-500 dark:bg-primary-400 z-20" />
      )}
      <div className="flex items-center w-full gap-0.5">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="flex h-auto flex-1 min-w-0 items-center justify-start gap-0.5 bg-transparent p-0 text-left text-inherit font-inherit uppercase tracking-wider shadow-none hover:bg-transparent"
          onClick={handleClick}
          tabIndex={-1}
          // A column description shows in the table's tooltip instead.
          title={column.description ? undefined : t('TABLE.SORT_MULTI_HINT') || 'Click to sort. Shift+click to add to the sort.'}
        >
          {column.renderHeader ? (
            // Inline so the sort indicator stays on the same line as block-level header content.
            <span className="inline-flex min-w-0 max-w-full items-center align-middle">
              {column.renderHeader(column)}
            </span>
          ) : (
            <span className="truncate">{column.header}</span>
          )}
          {(column.sortable !== false) && (
            <SortIndicator direction={sortDir} index={sortIndex} count={sortCount} />
          )}
        </Button>

        {/* Filter icon — opens the in-place value-checklist dropdown */}
        {filterCtx?.setFieldFilter ? (
          <HeaderFilterDropdown
            field={column.field}
            header={column.header}
            filterActive={filterActive}
          >
            <FilterIcon active={filterActive} />
          </HeaderFilterDropdown>
        ) : onFilterClick ? (
          <IconButton
            type="button"
            variant="ghost"
            className="h-5 w-5 flex-shrink-0 p-0 shadow-none hover:bg-transparent"
            onClick={(e) => {
              e.stopPropagation();
              onFilterClick();
            }}
            tabIndex={-1}
            {...{ [GRID_FILTER_TRIGGER_ATTR]: '' }}
            aria-label={filterActive ? (t('TABLE.FILTER_ACTIVE_ON', { param0: column.header }) || `Filter active on ${column.header}`) : (t('TABLE.ADD_FILTER_FOR', { param0: column.header }) || `Add filter for ${column.header}`)}
            title={filterActive ? (t('TABLE.FILTER_ACTIVE') || 'Filter active') : (t('TABLE.ADD_FILTER') || 'Add filter')}
          >
            <FilterIcon active={filterActive} />
          </IconButton>
        ) : null}
      </div>
      {column.description && (
        <span id={descriptionId} className="sr-only">
          {column.description}
        </span>
      )}

      {/* Resize handle */}
      {resizable && (
        <div
          className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-primary-400 dark:hover:bg-primary-500 active:bg-primary-500 dark:active:bg-primary-400"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => {
            const offsetW = thRef.current?.offsetWidth;
            const propW = column.width;
            const actualWidth = offsetW ?? propW ?? 100;
            console.log('[resize-start]', column.field, { offsetW, propW, actualWidth, thRef: thRef.current });
            onResizeStart?.(column.field, actualWidth, e);
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onAutoSize?.(column.field);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            const current = thRef.current?.offsetWidth ?? column.width ?? 100;
            const rtl = thRef.current ? getComputedStyle(thRef.current).direction === 'rtl' : false;
            const step = (e.key === 'ArrowRight') !== rtl ? RESIZE_STEP : -RESIZE_STEP;
            onResize?.(column.field, Math.max(column.minWidth ?? 50, current + step));
          }}
          role="separator"
          tabIndex={-1}
          aria-orientation="vertical"
          aria-valuenow={column.width ?? 100}
          aria-valuemin={column.minWidth ?? 50}
          aria-label={t('TABLE.RESIZE_COLUMN', { param0: column.header }) || `Resize column ${column.header}`}
        />
      )}
    </th>
  );
}

// ───────────────────────────────────────────────────────────
// Aggregate Footer (plain-mode totals)
// ───────────────────────────────────────────────────────────

/** Parse aggregate keys like "sum(salary)" → { fn, field } */
function parseAggKey(key: string): { fn: string; field: string | null } {
  const m = key.match(/^(\w+)\((\w+)\)$/);
  if (m) return { fn: m[1], field: m[2] };
  return { fn: key, field: null };
}

/** Number of footer rows AggregateFooter renders (one per aggregate function) */
function aggregateFooterRowCount(aggregates?: Record<string, unknown>): number {
  return new Set(Object.keys(aggregates ?? {}).map((key) => parseAggKey(key).fn)).size;
}

interface AggregateFooterProps {
  aggregates: Record<string, unknown>;
  aggFnLabels?: Record<string, string>;
  visibleColumns: TableColumn[];
  locale?: string;
  pinStyles?: Map<string, React.CSSProperties>;
  pinnedCount?: number;
  /** Extra leading cells (e.g. the selection checkbox column) */
  leadingCells?: number;
  /** aria-rowindex of the first footer row */
  firstRowIndex: number;
}

function AggregateFooter({ aggregates, aggFnLabels, visibleColumns, locale, pinStyles, pinnedCount = 0, leadingCells = 0, firstRowIndex }: AggregateFooterProps) {
  const { t } = useTranslation();
  // Group aggregate entries by function name so each fn gets its own row
  const byFn = new Map<string, { field: string | null; value: unknown }[]>();
  for (const [key, value] of Object.entries(aggregates)) {
    const { fn, field } = parseAggKey(key);
    if (!byFn.has(fn)) byFn.set(fn, []);
    byFn.get(fn)!.push({ field, value });
  }

  return (
    <tfoot className="wcdv-agg-footer sticky bottom-0 bg-muted border-t-2 border-border font-semibold text-sm">
      {[...byFn.entries()].map(([fn, entries], fnIdx) => {
        const rawLabel = aggFnLabels?.[fn] ?? fn;
        const label = t(rawLabel);
        // Build a field→value map for quick lookup
        const fieldMap = new Map(
          entries.filter((e) => e.field != null).map((e) => [e.field!, e.value]),
        );

        return (
          <tr key={fn} className="border-t border-border" aria-rowindex={firstRowIndex + fnIdx}>
            {leadingCells > 0 && (
              <td
                colSpan={leadingCells}
                className="px-2 py-1 border-r border-border"
              />
            )}
            {visibleColumns.map((col, idx) => {
              const val = fieldMap.get(col.field);
              const footPinStyle = pinStyles?.get(col.field);
              const isLastPin = pinnedCount > 0 && idx === pinnedCount - 1;
              const pinCls = `${footPinStyle ? ' bg-inherit' : ''}${isLastPin ? ' wcdv-pin-separator' : ''}`;
              if (val !== undefined) {
                const formatted = formatAggregateNumber(val, locale);
                return (
                  <td
                    key={col.field}
                    className={`px-2 py-1 text-right border-r border-border${pinCls}`}
                    style={footPinStyle}
                    title={`${label}: ${formatted}`}
                  >
                    <span className="text-muted-foreground text-xs mr-1">{label}</span>
                    {formatted}
                  </td>
                );
              }
              // First column of the row — show the function label if no value
              if (idx === 0) {
                return (
                  <td
                    key={col.field}
                    className={`px-2 py-1 border-r border-border text-muted-foreground text-xs uppercase tracking-wider${pinCls}`}
                    style={footPinStyle}
                  >
                    {label}
                  </td>
                );
              }
              return (
                <td key={col.field} className={`px-2 py-1 border-r border-border${pinCls}`} style={footPinStyle} />
              );
            })}
          </tr>
        );
      })}
    </tfoot>
  );
}

// ───────────────────────────────────────────────────────────
// PlainTable
// ───────────────────────────────────────────────────────────

export function PlainTable({
  columns: initialColumns,
  rows,
  sorts,
  features = {},
  totalRows,
  limit,
  formatCell,
  getRowClassName,
  getRowStyle,
  emptyState,
  filtered = false,
  getRowContextMenuItems,
  resolveSelectedRows,
  onCellEdit,
  dateFormats: controlledDateFormats,
  onDateFormatChange,
  globalSearchQuery = '',
  renderDetailRow,
  detailRowsExpanded,
  aggregates,
  aggFnLabels,
  showRowCount = true,
  onSort,
  onRowClick,
  onRowDoubleClick,
  onColumnResize,
  onColumnReorder,
  onHeaderContextMenu,
  onShowMore,
  onShowAll,
  rowScrollerRef,
  onSelectionChange,
  initialSelectedRows,
  selectedRows,
  className = '',
}: BaseTableProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  // ── Filter context (provided by DataGrid) ─────
  const filterCtx = useFilterContext();
  // ── Column config context (provided by DataGrid) ─
  const colConfigCtx = useColumnConfig();

  // ── Column state ───────────────────────────────
  // Widths and hides made in this table, over the columns from props. Columns
  // are re-derived each render so their callbacks (renderCell, tooltip…) stay current.
  const [columnOverrides, setColumnOverrides] = useState<
    Record<string, Pick<TableColumn, 'width' | 'visible'>>
  >({});
  const columns = useMemo(
    () =>
      initialColumns.map((c) =>
        columnOverrides[c.field] ? { ...c, ...columnOverrides[c.field] } : c,
      ),
    [initialColumns, columnOverrides],
  );
  const overrideColumn = useCallback(
    (field: string, override: Pick<TableColumn, 'width' | 'visible'>) =>
      setColumnOverrides((prev) => ({ ...prev, [field]: { ...prev[field], ...override } })),
    [],
  );

  // ── Selection state ────────────────────────────
  const checkboxSelection = features.rowSelection === 'checkbox';
  const { selection, setSelection, headerState, toggleRow, toggleAll } =
    useRowSelection(rows, onSelectionChange, initialSelectedRows, selectedRows);

  // ── Detail row expansion state ──────────────────
  const hasDetailRows = Boolean(renderDetailRow);
  const [expandedDetailRows, setExpandedDetailRows] = useState<Set<number>>(new Set());
  const toggleDetailRow = useCallback((rowNum: number) => {
    setExpandedDetailRows((prev) => {
      const next = new Set(prev);
      if (next.has(rowNum)) next.delete(rowNum);
      else next.add(rowNum);
      return next;
    });
  }, []);
  /** Leading utility cells before the data columns (detail toggle + checkbox) */
  const leadingCells = (hasDetailRows ? 1 : 0) + (checkboxSelection ? 1 : 0);

  // Sync with the expand-all/collapse-all prop — edge-triggered: it overrides
  // individual toggles only when the prop value or the row membership (stable
  // row ids, not array identity) actually changes.
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const rowIdsKey = useMemo(
    () => rows.map((r) => String(r.rowId ?? r.rowNum)).join('\u0000'),
    [rows],
  );
  useEffect(() => {
    if (detailRowsExpanded === undefined) return;
    setExpandedDetailRows(
      detailRowsExpanded
        ? new Set(rowsRef.current.map((r) => r.rowNum))
        : new Set(),
    );
  }, [detailRowsExpanded, rowIdsKey]);

  const allDetailsExpanded =
    hasDetailRows && rows.length > 0 && rows.every((r) => expandedDetailRows.has(r.rowNum));
  const toggleAllDetailRows = useCallback(() => {
    setExpandedDetailRows((prev) =>
      rows.length > 0 && rows.every((r) => prev.has(r.rowNum))
        ? new Set()
        : new Set(rows.map((r) => r.rowNum)),
    );
  }, [rows]);

  // ARIA row bookkeeping: the header row is row 1, and expanded detail rows
  // are real grid rows, so they count toward aria-rowcount and shift
  // subsequent aria-rowindex values.
  const ariaRowIndexes = useMemo(() => {
    let expandedSoFar = 0;
    return rows.map((row, i) => {
      const index = i + 2 + expandedSoFar;
      if (hasDetailRows && expandedDetailRows.has(row.rowNum)) expandedSoFar += 1;
      return index;
    });
  }, [rows, hasDetailRows, expandedDetailRows]);
  const expandedVisibleCount = hasDetailRows
    ? rows.reduce((n, r) => n + (expandedDetailRows.has(r.rowNum) ? 1 : 0), 0)
    : 0;
  // The empty-state message occupies one body row. A total below the rows
  // shown is stale (DataVisNitro can report 0), so the rows win.
  const bodyRowCount =
    rows.length === 0 ? 1 : Math.max(totalRows ?? 0, rows.length) + expandedVisibleCount;
  const footerRowCount = aggregateFooterRowCount(aggregates);
  const ariaRowCount = 1 + bodyRowCount + footerRowCount;

  // ── Context menu state ─────────────────────────
  const [contextMenu, setContextMenu] = useState<{
    open: boolean;
    position: { x: number; y: number };
    field: string;
  }>({ open: false, position: { x: 0, y: 0 }, field: '' });

  // ── Per-column date format overrides ──────────
  const [internalDateFormats, setInternalDateFormats] = useState<Record<string, DateFormatPreset>>({});
  const dateFormats = controlledDateFormats ?? internalDateFormats;

  const setDateFormat = useCallback((field: string, preset: DateFormatPreset) => {
    if (onDateFormatChange) {
      onDateFormatChange(field, preset);
      return;
    }
    setInternalDateFormats((prev) => ({ ...prev, [field]: preset }));
  }, [onDateFormatChange]);

  const tableRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pendingAutoShowRef = useRef(false);
  const isConstrained = useIsConstrained(scrollContainerRef);

  /** Whether the scroll container has scrolled (for header shadow) */
  const [scrolled, setScrolled] = useState(false);

  /** Native drag state: source field, target field, and insertion side */
  const dragSourceRef = useRef<string | null>(null);
  const [dragTarget, setDragTarget] = useState<{ field: string; side: InsertSide } | null>(null);

  // ── Visible columns (filtered + ordered by column config) ──
  const visibleColumns = useMemo(() => {
    const configured = colConfigCtx.configuredFields;
    const widths = colConfigCtx.columnWidths;
    const visible = columns
      .filter((c) =>
        configured?.has(c.field)
          ? !colConfigCtx.hiddenFields.has(c.field)
          : c.visible !== false && !colConfigCtx.hiddenFields.has(c.field),
      )
      .map((c) => (widths?.[c.field] !== undefined ? { ...c, width: widths[c.field] } : c));
    // If a column order is provided via config context, sort to match it
    if (colConfigCtx.columnOrder.length > 0) {
      const orderIndex = new Map(colConfigCtx.columnOrder.map((f, i) => [f, i]));
      visible.sort((a, b) => {
        const ai = orderIndex.get(a.field) ?? Infinity;
        const bi = orderIndex.get(b.field) ?? Infinity;
        return ai - bi;
      });
    }
    return visible;
  }, [columns, colConfigCtx.hiddenFields, colConfigCtx.columnOrder, colConfigCtx.configuredFields, colConfigCtx.columnWidths]);

  // ── Pinned column state ──
  const pinnedSet = colConfigCtx.pinnedFields;
  const pinnedCount = useMemo(
    () => visibleColumns.filter((c) => pinnedSet.has(c.field)).length,
    [visibleColumns, pinnedSet],
  );
  const [pinStyles, setPinStyles] = useState<Map<string, React.CSSProperties>>(new Map());

  // Measure actual <th> widths and compute sticky left offsets after render
  useLayoutEffect(() => {
    if (pinnedCount === 0) {
      setPinStyles((prev) => (prev.size === 0 ? prev : new Map()));
      return;
    }
    const thead = scrollContainerRef.current?.querySelector('thead');
    if (!thead) return;
    const ths = thead.querySelectorAll('th');
    const styles = new Map<string, React.CSSProperties>();
    let cumulativeLeft = 0;
    // Skip the leading utility headers (detail toggle, checkbox) — pinned
    // data columns start after them.
    for (let i = 0; i < pinnedCount && i + leadingCells < ths.length; i++) {
      const col = visibleColumns[i];
      const actualWidth = ths[i + leadingCells].offsetWidth;
      styles.set(col.field, {
        position: 'sticky',
        left: cumulativeLeft,
        zIndex: pinnedCount - i,
      });
      cumulativeLeft += actualWidth;
    }
    setPinStyles(styles);
  }, [pinnedCount, visibleColumns, columns, leadingCells]);

  // ── Column resize ─────────────────────────────
  const applyColumnWidth = useCallback(
    (field: string, width: number) => {
      console.log('[PlainTable] onResize callback', { field, width });
      overrideColumn(field, { width });
      colConfigCtx.setColumnWidth?.(field, width);
      onColumnResize?.(field, width);
    },
    [onColumnResize, colConfigCtx, overrideColumn],
  );
  const { handleResizeMouseDown } = useColumnResize(applyColumnWidth);

  // ── Column reorder ────────────────────────────
  const commitColumnReorder = useCallback(
    (fromIndex: number, toIndex: number) => {
      const fields = visibleColumns.map((c) => c.field);
      const [moved] = fields.splice(fromIndex, 1);
      fields.splice(toIndex, 0, moved);
      colConfigCtx.setColumnOrder(fields);
      onColumnReorder?.(fromIndex, toIndex);
    },
    [visibleColumns, colConfigCtx, onColumnReorder],
  );

  // ── Native drag handlers for column headers ──
  // Support both in-table column reorder and cross-zone drops
  // into the control panel (filter, group, pivot).

  const handleHeaderDragStart = useCallback(
    (field: string, e: React.DragEvent) => {
      dragSourceRef.current = field;
      e.dataTransfer.setData(COLUMN_DRAG_MIME, field);
      e.dataTransfer.effectAllowed = 'copyMove';
      // Set a semi-transparent drag image from the <th>
      const th = (e.target as HTMLElement).closest('th');
      if (th) e.dataTransfer.setDragImage(th, th.offsetWidth / 2, th.offsetHeight / 2);
    },
    [],
  );

  const handleHeaderDragOver = useCallback(
    (field: string, e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(COLUMN_DRAG_MIME)) return;
      // Enforce pin boundary: only allow drop on same-zone columns
      const sourceField = dragSourceRef.current;
      if (sourceField) {
        const sourceIsPinned = pinnedSet.has(sourceField);
        const targetIsPinned = pinnedSet.has(field);
        if (sourceIsPinned !== targetIsPinned) return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      // Determine insertion side based on cursor position within the <th>
      const th = (e.currentTarget as HTMLElement).closest('th');
      if (!th) return;
      const rect = th.getBoundingClientRect();
      const midX = rect.left + rect.width / 2;
      const side: InsertSide = e.clientX < midX ? 'before' : 'after';
      setDragTarget((prev) =>
        prev?.field === field && prev?.side === side ? prev : { field, side },
      );
    },
    [pinnedSet],
  );

  const handleHeaderDragLeave = useCallback((e: React.DragEvent) => {
    // Only clear if we're actually leaving the <th> (not entering a child)
    const th = (e.currentTarget as HTMLElement).closest('th');
    if (th && !th.contains(e.relatedTarget as Node)) {
      setDragTarget(null);
    }
  }, []);

  const handleHeaderDrop = useCallback(
    (targetField: string, e: React.DragEvent) => {
      e.preventDefault();
      setDragTarget(null);
      const sourceField = e.dataTransfer.getData(COLUMN_DRAG_MIME);
      if (!sourceField || sourceField === targetField) return;

      // Enforce pin boundary: pinned ↔ pinned only, unpinned ↔ unpinned only
      if (pinnedSet.has(sourceField) !== pinnedSet.has(targetField)) return;

      // Determine insertion side
      const th = (e.currentTarget as HTMLElement).closest('th');
      const rect = th?.getBoundingClientRect();
      const side: InsertSide = rect && e.clientX < rect.left + rect.width / 2 ? 'before' : 'after';

      const fields = visibleColumns.map((c) => c.field);
      const fromIndex = fields.indexOf(sourceField);
      let toIndex = fields.indexOf(targetField);
      if (fromIndex === -1 || toIndex === -1) return;

      // Adjust toIndex based on insertion side
      if (side === 'after') toIndex += 1;
      // Account for the source being removed first
      if (fromIndex < toIndex) toIndex -= 1;
      if (fromIndex === toIndex) return;

      commitColumnReorder(fromIndex, toIndex);
    },
    [visibleColumns, commitColumnReorder, pinnedSet],
  );

  const handleHeaderDragEnd = useCallback(() => {
    dragSourceRef.current = null;
    setDragTarget(null);
  }, []);

  // ── Copy (Ctrl/Cmd+C and the row menu) ─────────
  const clipboardEnabled = features.clipboard !== false;
  const rowMenuEnabled = features.rowContextMenu ?? Boolean(getRowContextMenuItems);
  /** Announced by the live region; the counter re-announces a repeated message. */
  const [liveStatus, setLiveStatus] = useState({ message: '', count: 0 });
  const announce = useCallback(
    (message: string) => setLiveStatus((prev) => ({ message, count: prev.count + 1 })),
    [],
  );

  /** Rows a copy from `row` covers: the selection when `row` is in a multi-row (or checkbox) selection, else `row`. */
  const copyRowsFor = useCallback(
    (row: TableRow): TableRow[] => {
      const ids = selection.selectedRows;
      const coversSelection = ids.has(row.rowNum) && (checkboxSelection ? ids.size > 0 : ids.size > 1);
      if (!coversSelection) return [row];
      return resolveSelectedRows?.(ids) ?? rows.filter((r) => ids.has(r.rowNum));
    },
    [selection.selectedRows, checkboxSelection, resolveSelectedRows, rows],
  );

  /** Copy one cell (a single row with a column) or whole rows as tab-separated text. */
  const copyRows = useCallback(
    async (targetRows: TableRow[], column: TableColumn | undefined, headers: boolean) => {
      const options = { locale, dateFormats };
      const single = targetRows.length === 1 && column;
      const text = single && !headers
        ? cellCopyText(targetRows[0], column, options)
        : rowsToTsv(targetRows, single ? [column] : visibleColumns, { headers, ...options });
      const copied = await copyToClipboard(text);
      const message = !copied
        ? t('TABLE.COPY_FAILED') || 'Could not copy to the clipboard'
        : single
          ? t('TABLE.COPIED_CELL') || 'Copied cell'
          : t('TABLE.COPIED_ROWS', { param0: targetRows.length }) || `Copied ${targetRows.length} rows`;
      announce(message);
    },
    [locale, dateFormats, visibleColumns, t, announce],
  );

  const copyShortcut = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘C' : 'Ctrl+C';
  /** The built-in Copy items for a menu opened on `targetRows` (and `column`). */
  const copyMenuItems = (targetRows: TableRow[], column?: TableColumn): ContextMenuItem[] => [
    {
      label: t('TABLE.COPY') || 'Copy',
      shortcut: copyShortcut,
      onClick: () => void copyRows(targetRows, column, false),
    },
    {
      label: t('TABLE.COPY_WITH_HEADERS') || 'Copy with headers',
      onClick: () => void copyRows(targetRows, column, true),
    },
  ];

  // ── Row context menu ──────────────────────────
  const [rowMenu, setRowMenu] = useState<{
    open: boolean;
    position: { x: number; y: number };
    items: ContextMenuItem[];
  }>({ open: false, position: { x: 0, y: 0 }, items: [] });
  const closeRowMenu = useCallback(() => setRowMenu((m) => ({ ...m, open: false })), []);

  const handleRowContextMenu = (row: TableRow, event: React.MouseEvent) => {
    const target = event.target as HTMLElement;
    // Links and form fields keep the browser's menu (open in new tab, paste…).
    if (target.closest('a[href], input, textarea, select, [contenteditable="true"]')) return;
    const field = target.closest<HTMLElement>('td')?.dataset.field;
    const column = visibleColumns.find((c) => c.field === field);
    const targetRows = copyRowsFor(row);
    const defaultItems = copyMenuItems(targetRows, targetRows.length === 1 ? column : undefined);
    const items = getRowContextMenuItems
      ? getRowContextMenuItems({ row, column, copyRows: targetRows, defaultItems })
      : defaultItems;
    if (!items?.length) return;
    event.preventDefault();
    setRowMenu({ open: true, position: { x: event.clientX, y: event.clientY }, items });
  };

  // ── Keyboard grid navigation ──────────────────
  const gridRef = useRef<HTMLTableElement>(null);

  // ── Inline editing ────────────────────────────
  const getCell = useCallback(
    (rowNum: number, field: string) =>
      gridRef.current?.querySelector<HTMLTableCellElement>(
        `tr[data-row-num="${rowNum}"] > td[data-field="${CSS.escape(field)}"]`,
      ) ?? null,
    [],
  );
  const editing = useCellEditing({ rows, columns: visibleColumns, onCellEdit, announce, getCell });
  const editTrigger = features.editTrigger ?? 'doubleClick';
  const rowNumOf = (cell: HTMLTableCellElement): number | null => {
    const value = (cell.parentElement as HTMLTableRowElement | null)?.dataset.rowNum;
    return value === undefined ? null : Number(value);
  };

  // ── Row virtualization ────────────────────────
  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const indexByRowNum = useMemo(() => new Map(rows.map((r, i) => [r.rowNum, i])), [rows]);
  /** The row holding keyboard focus, kept rendered while scrolled away. */
  const [focusedRowNum, setFocusedRowNum] = useState<number | null>(null);
  const keepIndexes = [selection.activeRow, editing.editing?.rowNum, focusedRowNum]
    .map((rowNum) => (rowNum == null ? undefined : indexByRowNum.get(rowNum)))
    .filter((index): index is number => index !== undefined);
  const rowKeyAt = useCallback((index: number) => {
    const row = rowsRef.current[index];
    return row ? (row.rowId ?? row.rowNum) : index;
  }, []);
  const rowWindow = useRowVirtualizer({
    enabled: features.virtualize === true && rows.length > 0,
    count: rows.length,
    scrollRef: scrollContainerRef,
    bodyRef: tbodyRef,
    constrained: isConstrained,
    keepIndexes,
    getItemKey: rowKeyAt,
  });
  const rowWindowRef = useRef(rowWindow);
  rowWindowRef.current = rowWindow;
  const virtualized = rowWindow !== null;
  useEffect(() => {
    if (!rowScrollerRef) return undefined;
    rowScrollerRef.current = virtualized
      ? (index, align) => rowWindowRef.current?.scrollToIndex(index, align)
      : null;
    return () => {
      rowScrollerRef.current = null;
    };
  }, [rowScrollerRef, virtualized]);
  // A row's measured height includes its detail row.
  useLayoutEffect(() => {
    rowWindowRef.current?.remeasure();
  }, [expandedDetailRows]);

  /** A cell to focus once its row renders (keyboard moves to rows off screen). */
  const pendingFocusRef = useRef<{ rowNum: number; cellIndex: number; reveal: boolean } | null>(null);
  useLayoutEffect(() => {
    const pending = pendingFocusRef.current;
    const table = gridRef.current;
    if (!pending || !table) return;
    const cell = table.querySelector<HTMLTableRowElement>(
      `tbody > tr[data-row-num="${pending.rowNum}"]`,
    )?.cells[pending.cellIndex];
    if (!cell) return;
    pendingFocusRef.current = null;
    if (!cell.hasAttribute('tabindex')) cell.tabIndex = -1;
    cell.focus({ preventScroll: true });
    if (pending.reveal) {
      updateScrollMargins(table);
      cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  });

  /** Make a row reached by the keyboard the active (and, outside checkbox mode, selected) row. */
  const selectNavigatedRow = (rowNum: number, extend: boolean) =>
    setSelection(
      checkboxSelection
        ? { ...selection, activeRow: rowNum }
        : {
            ...selection,
            activeRow: rowNum,
            selectedRows: extend ? new Set([...selection.selectedRows, rowNum]) : new Set([rowNum]),
          },
    );

  /**
   * Up / Down / PageUp / PageDown / Ctrl+End to a data row that isn't
   * rendered, or isn't next in the DOM; the header and footer sit just before
   * the first row and after the last. Moves the DOM grid can make itself
   * (to adjacent rows, detail rows, the header or footer) are left to it.
   */
  const moveToVirtualRow = (event: React.KeyboardEvent, cell: HTMLTableCellElement) => {
    const table = gridRef.current;
    if (!rowWindow || !table) return false;
    const tr = cell.parentElement as HTMLTableRowElement;
    const section = tr.parentElement?.tagName;
    const rowNum = rowNumOf(cell);
    const from =
      section === 'THEAD' ? -1
      : section === 'TFOOT' ? rows.length
      : rowNum === null ? undefined
      : indexByRowNum.get(rowNum);
    if (from === undefined) return false;
    const move = keyToMove(event, getComputedStyle(table).direction === 'rtl');
    let target: number;
    switch (move) {
      case 'down':
      case 'up': {
        const body = table.tBodies[0];
        const adjacent = move === 'down'
          ? (tr.nextElementSibling ?? (section === 'THEAD' ? body?.firstElementChild : null))
          : (tr.previousElementSibling ?? (section === 'TFOOT' ? body?.lastElementChild : null));
        if (adjacent && !adjacent.hasAttribute(GRID_SPACER_ATTR)) return false;
        target = from + (move === 'down' ? 1 : -1);
        break;
      }
      case 'pageDown':
        target = Math.min(from + rowWindow.pageSize(), rows.length - 1);
        break;
      case 'pageUp':
        target = Math.max(from - rowWindow.pageSize(), 0);
        break;
      case 'gridEnd':
        if (table.tFoot) return false;
        target = rows.length - 1;
        break;
      default:
        return false;
    }
    if (target < 0 || target >= rows.length || target === from) return false;
    event.preventDefault();
    const targetRowNum = rows[target].rowNum;
    pendingFocusRef.current = {
      rowNum: targetRowNum,
      cellIndex: move === 'gridEnd' ? tr.cells.length - 1 : cell.cellIndex,
      reveal: move === 'gridEnd',
    };
    selectNavigatedRow(targetRowNum, event.shiftKey);
    rowWindow.scrollToIndex(target, 'auto');
    return true;
  };

  const gridNavProps = useGridNavigation(gridRef, {
    enabled: features.keyboardNav !== false,
    onCellKeyDown: (event, cell) => {
      // Enter / F2 / typing starts editing an editable cell.
      const editRowNum = rowNumOf(cell);
      const editColumn = visibleColumns.find((c) => c.field === cell.dataset.field);
      const editRow = editRowNum === null ? undefined : rows.find((r) => r.rowNum === editRowNum);
      if (editRow && editColumn && isCellEditable(editColumn, editRow)) {
        const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
        let eventKey: string | null | undefined;
        if (event.key === 'Enter' || event.key === 'F2') eventKey = null;
        else if (plain && (event.key === 'Backspace' || event.key === 'Delete')) eventKey = '';
        else if (plain && event.key.length === 1 && event.key !== ' ') eventKey = event.key;
        if (eventKey !== undefined) {
          event.preventDefault();
          editing.startEdit(editRow, editColumn, eventKey);
          return true;
        }
      }
      // Ctrl/Cmd+C on a body cell, unless the user has selected text to copy.
      if (
        clipboardEnabled
        && (event.ctrlKey || event.metaKey)
        && !event.altKey
        && !event.shiftKey
        && event.key.toLowerCase() === 'c'
        && window.getSelection()?.isCollapsed !== false
      ) {
        const copyRowNum = rowNumOf(cell);
        const row = copyRowNum === null ? undefined : rows.find((r) => r.rowNum === copyRowNum);
        if (row) {
          event.preventDefault();
          const targetRows = copyRowsFor(row);
          const column = visibleColumns.find((c) => c.field === cell.dataset.field);
          void copyRows(targetRows, targetRows.length === 1 ? column : undefined, false);
          return true;
        }
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setSelection({ ...selection, activeRow: null, selectedRows: new Set() });
        return true;
      }
      const rowNum = rowNumOf(cell);
      if (event.key === ' ' && checkboxSelection && rowNum !== null) {
        event.preventDefault();
        toggleRow(rowNum);
        return true;
      }
      if (moveToVirtualRow(event, cell)) return true;
      return false;
    },
    // Moving to another data row makes it the active (and, outside checkbox
    // mode, selected) row; Shift extends the selection.
    onCellNavigate: (cell, previous, event) => {
      const rowNum = rowNumOf(cell);
      if (rowNum === null || rowNum === rowNumOf(previous)) return;
      selectNavigatedRow(rowNum, event.shiftKey);
    },
  });

  // ── Column auto-size ──────────────────────────
  const autoSizeColumn = useCallback(
    (field: string) => {
      const table = gridRef.current;
      const column = visibleColumns.find((c) => c.field === field);
      if (!table || !column) return;
      const width = measureColumnWidth(table, field);
      if (width !== null) applyColumnWidth(field, clampColumnWidth(width, column));
    },
    [visibleColumns, applyColumnWidth],
  );

  // ── Cell and header tooltips ──────────────────
  // One shared tooltip; the lookups go through a ref so the handlers stay
  // stable and hovering never re-renders the table.
  const tooltipRef = useRef<CellTooltipController>(null);
  const hasTooltips = visibleColumns.some((c) => c.tooltip || c.description);
  const tooltipLookupRef = useRef({ rows, visibleColumns });
  tooltipLookupRef.current = { rows, visibleColumns };
  const resolveTooltip = useCallback((anchor: HTMLElement): React.ReactNode => {
    const { rows: currentRows, visibleColumns: currentColumns } = tooltipLookupRef.current;
    const column = currentColumns.find((c) => c.field === anchor.dataset.field);
    if (!column) return null;
    if (anchor.tagName === 'TH') return column.description;
    const rowNum = (anchor.parentElement as HTMLElement | null)?.dataset.rowNum;
    const row = currentRows.find((r) => String(r.rowNum) === rowNum);
    if (!row || !column.tooltip) return null;
    return column.tooltip(row.data[column.field], row.data, column);
  }, []);
  /** The header or data cell of this table that an event happened in. */
  const tooltipAnchorOf = (target: EventTarget): HTMLElement | null => {
    const anchor = (target as Element).closest?.<HTMLElement>('th[data-field], td[data-field]');
    return anchor && anchor.closest('table') === gridRef.current ? anchor : null;
  };
  const tooltipHandlers = hasTooltips
    ? {
        onMouseOver: (e: React.MouseEvent) => {
          const anchor = tooltipAnchorOf(e.target);
          if (!anchor) tooltipRef.current?.hide();
          else tooltipRef.current?.hover(anchor, resolveTooltip, { describe: anchor.tagName !== 'TH' });
        },
        onMouseLeave: () => tooltipRef.current?.hide(),
        onMouseDown: () => tooltipRef.current?.hide(),
        // Keyboard navigation focuses the cell itself.
        onFocus: (e: React.FocusEvent) => {
          const anchor = tooltipAnchorOf(e.target);
          if (anchor && anchor === e.target) {
            tooltipRef.current?.focus(anchor, resolveTooltip, { describe: anchor.tagName !== 'TH' });
          }
        },
        onBlur: () => tooltipRef.current?.hide(),
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === 'Escape') tooltipRef.current?.hide();
        },
      }
    : undefined;

  // ── Row click handler ─────────────────────────
  const handleRowClick = useCallback(
    (row: TableRow, event: React.MouseEvent) => {
      // Checkbox mode: clicking the row body only moves the active row —
      // the checkboxes own membership of the selection.
      const newSelection: SelectionState = checkboxSelection
        ? { ...selection, activeRow: row.rowNum }
        : {
            ...selection,
            activeRow: row.rowNum,
            selectedRows: event.shiftKey
              ? new Set([...selection.selectedRows, row.rowNum])
              : new Set([row.rowNum]),
          };
      setSelection(newSelection);
      onRowClick?.(row, event);
    },
    [selection, checkboxSelection, onRowClick, setSelection],
  );

  // ── Context menu handler ──────────────────────
  const handleHeaderContextMenu = useCallback(
    (field: string, event: React.MouseEvent) => {
      if (features.headerContextMenu === false) return;
      event.preventDefault();

      if (onHeaderContextMenu) {
        onHeaderContextMenu(field, event);
        return;
      }

      // Default context menu items
      setContextMenu({
        open: true,
        position: { x: event.clientX, y: event.clientY },
        field,
      });
    },
    [features.headerContextMenu, onHeaderContextMenu],
  );

  // Build default context menu items
  const contextMenuItems = useMemo<ContextMenuItem[]>(() => {
    const col = columns.find((c) => c.field === contextMenu.field);
    if (!col) return [];

    const items: ContextMenuItem[] = [
      {
        label: t('TABLE.SORT_ASC') || 'Sort Ascending',
        icon: <ChevronGlyphIcon className="h-4 w-4" direction="up" />,
        onClick: () => onSort?.(col.field, 'asc'),
      },
      {
        label: t('TABLE.SORT_DESC') || 'Sort Descending',
        icon: <ChevronGlyphIcon className="h-4 w-4" direction="down" />,
        onClick: () => onSort?.(col.field, 'desc'),
      },
      { separator: true, label: '' },
      {
        label: t('TABLE.HIDE_COLUMN') || 'Hide Column',
        icon: <SearchIcon className="h-4 w-4" />,
        onClick: () => {
          // Notify DataGrid via context so column config dialog stays in sync
          colConfigCtx.setColumnHidden(col.field, true);
          overrideColumn(col.field, { visible: false });
        },
      },
      {
        label: pinnedSet.has(col.field)
          ? (t('TABLE.UNPIN_COLUMN') || 'Unpin Column')
          : (t('TABLE.PIN_COLUMN') || 'Pin Column'),
        onClick: () => {
          colConfigCtx.setColumnPinned(col.field, !pinnedSet.has(col.field));
        },
      },
    ];

    // Date / datetime columns get a "Date Format" submenu
    const colType = col.typeInfo?.type;
    if (colType === 'date' || colType === 'datetime') {
      const current = dateFormats[col.field] ?? 'short';
      items.push(
        { separator: true, label: '' },
        {
          label: t('TABLE.DATE_FORMAT') || 'Date Format',
          icon: <CalendarIcon className="h-4 w-4" />,
          children: DATE_FORMAT_PRESETS.map((p) => ({
            label: `${p.label}  ${p.example}`,
            checked: current === p.key,
            onClick: () => setDateFormat(col.field, p.key),
          })),
        },
      );
    }

    return items;
  }, [contextMenu.field, columns, t, onSort, dateFormats, setDateFormat, colConfigCtx, pinnedSet, overrideColumn]);

  // ── Limit / Show More ─────────────────────────
  const isLimited = limit && totalRows && rows.length < totalRows;

  useEffect(() => {
    pendingAutoShowRef.current = false;
  }, [rows.length]);

  const handleScroll = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    // Track vertical scroll position for header shadow (only in constrained mode)
    if (isConstrained) {
      setScrolled(container.scrollTop > 0);
    }

    if (!isLimited || limit?.autoShowMore === false || !onShowMore || pendingAutoShowRef.current) {
      return;
    }

    const remainingScroll = container.scrollHeight - container.scrollTop - container.clientHeight;
    if (remainingScroll > 24) return;

    pendingAutoShowRef.current = true;
    onShowMore();
  }, [isConstrained, isLimited, limit?.autoShowMore, onShowMore]);

  // In viewport mode (not constrained), directly manipulate thead DOM for sticky + auto-show-more
  // Uses position:relative + top (not transform) to preserve pinned column sticky behavior.
  const theadRef = useRef<HTMLTableSectionElement>(null);
  useEffect(() => {
    if (isConstrained) return;

    function onWindowScroll() {
      const thead = theadRef.current;
      const container = scrollContainerRef.current;
      if (thead && container && features.stickyHeaders !== false) {
        const containerRect = container.getBoundingClientRect();
        const offset = -containerRect.top;
        if (offset > 0 && containerRect.bottom > thead.offsetHeight) {
          thead.style.position = 'relative';
          thead.style.top = `${offset}px`;
          if (!thead.classList.contains('wcdv-thead-shadow')) {
            thead.classList.add('wcdv-thead-shadow');
          }
        } else {
          if (thead.style.top) {
            thead.style.position = '';
            thead.style.top = '';
          }
          thead.classList.toggle('wcdv-thead-shadow', offset > 0);
        }
      }

      // Auto-show-more: trigger when near bottom of table content
      if (!isLimited || limit?.autoShowMore === false || !onShowMore || pendingAutoShowRef.current) {
        return;
      }
      if (!container) return;
      const containerRect = container.getBoundingClientRect();
      const remainingBelow = containerRect.bottom - window.innerHeight;
      if (remainingBelow > 24) return;
      pendingAutoShowRef.current = true;
      onShowMore();
    }

    window.addEventListener('scroll', onWindowScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onWindowScroll);
      const thead = theadRef.current;
      if (thead) {
        thead.style.position = '';
        thead.style.top = '';
        thead.classList.remove('wcdv-thead-shadow');
      }
    };
  }, [isConstrained, features.stickyHeaders, isLimited, limit?.autoShowMore, onShowMore]);

  // ── Cell rendering ────────────────────────────
  /** A cell's content, and whether a custom renderer (not the default) made it. */
  const renderCell = useCallback(
    (row: TableRow, column: TableColumn): { content: React.ReactNode; custom: boolean } => {
      // A value being saved (or just saved) shows until the row's data is replaced.
      const value = editing.valueOf(row, column.field);
      const data = Object.is(value, row.data[column.field]) ? row.data : { ...row.data, [column.field]: value };
      const custom = customCellContent(column, value, data, formatCell);
      if (custom !== undefined) return { content: custom, custom: true };
      const displayText = formatCellValue(value, column.typeInfo, locale, dateFormats[column.field]);
      if (!globalSearchQuery) return { content: displayText, custom: false };

      return {
        custom: false,
        content: splitHighlightedText(displayText, globalSearchQuery, locale).map((part, index) =>
          part.match ? (
            <mark key={index} className="wcdv-search-match">
              {part.text}
            </mark>
          ) : (
            <Fragment key={index}>{part.text}</Fragment>
          ),
        ),
      };
    },
    [formatCell, locale, dateFormats, globalSearchQuery, editing.valueOf],
  );

  /** Stands in for rows a virtualized table hasn't rendered. */
  const spacerRow = (height: number, key?: string) => (
    <tr key={key} aria-hidden="true" className="wcdv-spacer-tr" {...{ [GRID_SPACER_ATTR]: '' }}>
      <td colSpan={visibleColumns.length + leadingCells} style={{ height, padding: 0, border: 0 }} />
    </tr>
  );

  // ── Cell alignment ────────────────────────────
  const getCellAlign = useCallback((col: TableColumn): string => {
    if (col.align) return `text-${col.align}`;
    // Auto right-align numeric and date types
    if (
      col.typeInfo?.type &&
      ['number', 'currency', 'integer', 'float', 'percent', 'date', 'datetime'].includes(
        col.typeInfo.type,
      )
    ) {
      return 'text-right';
    }
    return 'text-left';
  }, []);

  return (
    <div
      ref={tableRef}
      className={`wcdv-plain-table flex flex-col flex-1 min-h-0 ${className}`}
    >
      <div
        ref={scrollContainerRef}
        className={`wcdv-table-scroll flex-1 min-h-0 overflow-x-auto${isConstrained ? ' overflow-y-auto' : ''}`}
        data-testid="plain-table-scroll"
        onScroll={handleScroll}
        {...tooltipHandlers}
      >
          <table
            ref={gridRef}
            className="min-w-full border-collapse"
            role="grid"
            aria-colcount={visibleColumns.length + leadingCells}
            aria-rowcount={ariaRowCount}
            {...gridNavProps}
            onFocus={(event) => {
              gridNavProps.onFocus?.(event);
              if (!virtualized) return;
              const focusedRow = (event.target as Element).closest('tr[data-row-num]');
              setFocusedRowNum(focusedRow ? Number(focusedRow.getAttribute('data-row-num')) : null);
            }}
          >
            <caption className="sr-only">{t('TABLE.CAPTION', { param0: t('GRID_TOOLBAR.PLAIN.ROW_MODE') }) || 'Data table: Plain'}</caption>
            {/* ── Header ── */}
            <thead
              ref={theadRef}
              className={
                features.stickyHeaders !== false
                  ? `${isConstrained ? 'sticky top-0' : ''} z-10 bg-muted${isConstrained && scrolled ? ' wcdv-thead-shadow' : ''}`
                  : ''
              }
            >
              <tr aria-rowindex={1}>
                  {hasDetailRows && (
                    <th
                      className="wcdv-th wcdv-th-detail w-9 border-r border-border px-1 py-1 text-center align-middle"
                      role="columnheader"
                      scope="col"
                    >
                      <IconButton
                        aria-expanded={allDetailsExpanded}
                        aria-label={
                          t('TABLE.TOGGLE_ALL_DETAILS') ||
                          (allDetailsExpanded ? 'Collapse all row details' : 'Expand all row details')
                        }
                        onClick={toggleAllDetailRows}
                      >
                        <DisclosureGlyphIcon className="h-4 w-4" expanded={allDetailsExpanded} />
                      </IconButton>
                    </th>
                  )}
                  {checkboxSelection && (
                    <th
                      className="wcdv-th wcdv-th-select w-9 border-r border-border px-2 py-1 text-center align-middle"
                      role="columnheader"
                      scope="col"
                    >
                      <Checkbox
                        aria-label={t('TABLE.SELECT_ALL_ROWS') || 'Select all rows'}
                        checked={headerState === 'all'}
                        indeterminate={headerState === 'some'}
                        onChange={toggleAll}
                      />
                    </th>
                  )}
                  {visibleColumns.map((col, colIdx) => {
                    const sortInfo = findSort(sorts, col.field);
                    return (
                    <HeaderCell
                      key={col.field}
                      column={col}
                      sortDir={sortInfo?.direction}
                      sortIndex={sortInfo?.index}
                      sortCount={sorts?.length ?? 0}
                      resizable={
                        features.columnResize !== false &&
                        col.resizable !== false
                      }
                      filterActive={
                        filterCtx?.filterSpec
                          ? Boolean(filterCtx.filterSpec[col.field])
                          : filterCtx?.activeFilterFields.has(col.field)
                      }
                      pinStyle={pinStyles.get(col.field)}
                      isLastPinned={pinnedCount > 0 && colIdx === pinnedCount - 1}
                      onFilterClick={
                        filterCtx
                          ? () => {
                              if (filterCtx.activeFilterFields.has(col.field)) {
                                filterCtx.removeFilterColumn(col.field);
                              } else {
                                filterCtx.addFilterColumn(col.field);
                              }
                            }
                          : undefined
                      }
                      onSort={onSort}
                      onResizeStart={handleResizeMouseDown}
                      onResize={applyColumnWidth}
                      onAutoSize={autoSizeColumn}
                      onContextMenu={handleHeaderContextMenu}
                      insertIndicator={
                        dragTarget?.field === col.field ? dragTarget.side : null
                      }
                      onHeaderDragStart={handleHeaderDragStart}
                      onHeaderDragOver={handleHeaderDragOver}
                      onHeaderDragLeave={handleHeaderDragLeave}
                      onHeaderDrop={handleHeaderDrop}
                      onHeaderDragEnd={handleHeaderDragEnd}
                    />
                    );
                  })}
              </tr>
            </thead>

            {/* ── Body ── */}
            <tbody ref={tbodyRef}>
              {rows.length === 0 ? (
                <tr aria-rowindex={2}>
                  {emptyState !== undefined ? (
                    <td className="wcdv-td-empty" colSpan={visibleColumns.length + leadingCells}>
                      {typeof emptyState === 'function' ? emptyState({ filtered }) : emptyState}
                    </td>
                  ) : (
                    <td
                      colSpan={visibleColumns.length + leadingCells}
                      className="px-4 py-8 text-center text-sm text-muted-foreground"
                    >
                      {t('TABLE.NO_DATA') || 'No data to display'}
                    </td>
                  )}
                </tr>
              ) : (
                <>
                {(rowWindow?.items ?? rows.map((_, index) => ({ index, gapBefore: 0 }))).map(({ index: rowIdx, gapBefore }) => {
                  const row = rows[rowIdx];
                  const isActive = selection.activeRow === row.rowNum;
                  const isSelected = selection.selectedRows.has(row.rowNum);
                  const isExpanded = hasDetailRows && expandedDetailRows.has(row.rowNum);
                  const zebraClass =
                    features.zebraStripe !== false && rowIdx % 2 === 1
                      ? 'wcdv-tr-zebra bg-muted/50'
                      : '';

                  return (
                    <Fragment key={row.rowId ?? row.rowNum}>
                    {gapBefore > 0 && spacerRow(gapBefore)}
                    <tr
                      ref={rowWindow?.measureRow}
                      data-index={rowWindow ? rowIdx : undefined}
                      data-row-num={row.rowNum}
                      className={`wcdv-tr border-b border-border transition-colors
                        ${zebraClass}
                        ${isActive ? 'bg-primary-50 dark:bg-primary-900/30 ring-1 ring-inset ring-primary-200 dark:ring-primary-700' : ''}
                        ${isSelected && !isActive ? 'bg-primary-50/50 dark:bg-primary-900/20' : ''}
                        ${!isActive && !isSelected ? 'hover:bg-muted' : ''}
                        ${getRowClassName?.(row) ?? ''}
                      `}
                      style={getRowStyle?.(row)}
                      role="row"
                      aria-rowindex={ariaRowIndexes[rowIdx]}
                      aria-selected={isSelected}
                      onClick={(e) => handleRowClick(row, e)}
                      onContextMenu={rowMenuEnabled ? (e) => handleRowContextMenu(row, e) : undefined}
                      onDoubleClick={
                        onRowDoubleClick
                          ? (e) => onRowDoubleClick(row, e)
                          : undefined
                      }
                    >
                      {hasDetailRows && (
                        <td
                          className="wcdv-td wcdv-td-detail-toggle w-9 border-r border-border px-1 py-1 text-center align-middle"
                          role="gridcell"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <IconButton
                            aria-expanded={isExpanded}
                            aria-label={
                              isExpanded
                                ? (t('TABLE.COLLAPSE_DETAIL') || 'Collapse row details')
                                : (t('TABLE.EXPAND_DETAIL') || 'Expand row details')
                            }
                            onClick={() => toggleDetailRow(row.rowNum)}
                          >
                            <DisclosureGlyphIcon className="h-4 w-4" expanded={isExpanded} />
                          </IconButton>
                        </td>
                      )}
                      {checkboxSelection && (
                        <td
                          className="wcdv-td wcdv-td-select w-9 border-r border-border px-2 py-1 text-center align-middle"
                          role="gridcell"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Checkbox
                            aria-label={t('TABLE.SELECT_ROW') || 'Select row'}
                            checked={isSelected}
                            onChange={() => toggleRow(row.rowNum)}
                          />
                        </td>
                      )}
                      {visibleColumns.map((col, colIdx) => {
                        const bodyPinStyle = pinStyles.get(col.field);
                        const isLastPin = pinnedCount > 0 && colIdx === pinnedCount - 1;
                        const cell = renderCell(row, col);
                        const customCellMatches =
                          cell.custom
                          && cellMatchesGlobalSearch(row.data, col, globalSearchQuery, { locale, dateFormats });
                        const editable = isCellEditable(col, row);
                        const isEditing = editing.editing?.rowNum === row.rowNum && editing.editing.field === col.field;
                        const saving = editable && editing.isSaving(row.rowNum, col.field);
                        const editError = editable ? editing.errorOf(row.rowNum, col.field) : undefined;
                        const startFromPointer = (e: React.MouseEvent) => {
                          if (!editable || isEditing) return;
                          e.stopPropagation();
                          editing.startEdit(row, col);
                        };
                        return (
                        <td
                          key={col.field}
                          data-field={col.field}
                          className={`wcdv-td border-r border-border px-2 py-1 text-sm ${getCellAlign(col)} ${
                            features.rowMode === 'clipped' && !isEditing
                              ? 'truncate max-w-0'
                              : ''
                          } ${col.className ?? ''}${bodyPinStyle ? ' bg-card' : ''}${isLastPin ? ' wcdv-pin-separator' : ''}${customCellMatches ? ' wcdv-search-cell-match' : ''}${editable ? ' wcdv-td-editable' : ''}${isEditing ? ' wcdv-td-editing' : ''}${saving ? ' wcdv-td-saving' : ''}${editError ? ' wcdv-td-edit-error' : ''}`}
                          style={{
                            width: col.width,
                            minWidth: col.minWidth ?? 50,
                            maxWidth: col.maxWidth,
                            ...bodyPinStyle,
                          }}
                          role="gridcell"
                          aria-readonly={editable ? false : undefined}
                          aria-busy={saving || undefined}
                          aria-invalid={editError ? true : undefined}
                          title={editError}
                          onClick={editTrigger === 'click' ? startFromPointer : undefined}
                          onDoubleClick={editTrigger === 'doubleClick' ? startFromPointer : undefined}
                        >
                          {isEditing ? (
                            <CellEditorHost
                              row={row}
                              column={col}
                              value={editing.valueOf(row, col.field)}
                              eventKey={editing.editing!.eventKey}
                              error={editing.editing!.error}
                              onValueChange={editing.reportValue}
                              onStop={editing.stopEdit}
                            />
                          ) : (
                            cell.content
                          )}
                        </td>
                        );
                      })}
                    </tr>
                    {isExpanded && renderDetailRow && (
                      <tr
                        className="wcdv-detail-tr border-b border-border"
                        role="row"
                        aria-rowindex={ariaRowIndexes[rowIdx] + 1}
                      >
                        <td
                          className="wcdv-detail-td bg-muted/50 px-3 py-2"
                          colSpan={visibleColumns.length + leadingCells}
                          role="gridcell"
                        >
                          {renderDetailRow(row)}
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  );
                })}
                {rowWindow && rowWindow.gapAfter > 0 && spacerRow(rowWindow.gapAfter, 'wcdv-spacer-end')}
                </>
              )}
            </tbody>

            {/* ── Aggregate footer ── */}
            {aggregates && Object.keys(aggregates).length > 0 && (
              <AggregateFooter
                aggregates={aggregates}
                aggFnLabels={aggFnLabels}
                visibleColumns={visibleColumns}
                locale={locale}
                pinStyles={pinStyles}
                pinnedCount={pinnedCount}
                leadingCells={leadingCells}
                firstRowIndex={ariaRowCount - footerRowCount + 1}
              />
            )}
          </table>
      </div>

      {/* ── Footer: show more / row count ── */}
      {(isLimited || (showRowCount && totalRows != null)) && (
        <div className="wcdv-table-footer flex items-center justify-between border-t border-border bg-muted px-3 py-1.5 text-xs text-muted-foreground">
          {showRowCount ? (
            <span>
              {t('TABLE.SHOWING') || 'Showing'} {rows.length}
              {totalRows != null && totalRows > rows.length && (
                <>
                  {' '}
                  {t('TABLE.OF') || 'of'} {totalRows}
                </>
              )}
              {' '}
              {t('TABLE.ROWS') || 'rows'}
            </span>
          ) : (
            <span />
          )}

          {isLimited && (
            <div className="flex gap-2">
              <TableActionButton
                type="button"
                variant="ghost"
                className="h-auto px-2 py-0.5 text-primary-600 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/30"
                onClick={onShowMore}
                aria-label={t('TABLE.SHOW_MORE') || 'Show more rows'}
              >
                {t('TABLE.SHOW_MORE') || 'Show More'}
              </TableActionButton>
              <TableActionButton
                type="button"
                variant="ghost"
                className="h-auto px-2 py-0.5 text-primary-600 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/30"
                onClick={onShowAll}
                aria-label={t('TABLE.SHOW_ALL') || 'Show all rows'}
              >
                {t('TABLE.SHOW_ALL') || 'Show All'}
              </TableActionButton>
            </div>
          )}
        </div>
      )}

      {hasTooltips && <CellTooltipLayer ref={tooltipRef} />}

      {/* ── Row context menu ── */}
      {rowMenuEnabled && (
        <HeaderContextMenu
          open={rowMenu.open}
          position={rowMenu.position}
          items={rowMenu.items}
          onClose={closeRowMenu}
          label={t('TABLE.ROW_OPTIONS') || 'Row options'}
        />
      )}

      <div className="sr-only" role="status" aria-live="polite">
        {liveStatus.message && <span key={liveStatus.count}>{liveStatus.message}</span>}
      </div>

      {/* ── Context Menu ── */}
      <HeaderContextMenu
        open={contextMenu.open}
        position={contextMenu.position}
        items={contextMenuItems}
        onClose={() => setContextMenu((s) => ({ ...s, open: false }))}
      />
    </div>
  );
}
