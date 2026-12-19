/**
 * PlainTableBody — the plain table's `<tbody>`, and the row and column
 * virtualizers that decide which rows and columns it renders. Kept apart
 * from PlainTable so that scrolling (which updates the virtualizers)
 * re-renders only the body, not the header, footer or toolbar; rows
 * themselves are memoized (PlainTableRow).
 */

import { Fragment, useLayoutEffect, useMemo, useRef } from 'react';

import type { SelectionState, TableRow } from './types';
import type { EditingCell } from './useCellEditing';
import { GRID_SPACER_ATTR } from './useGridNavigation';
import { PlainTableRow, type PlainTableRowContext } from './PlainTableRow';
import { useRowVirtualizer, type RowWindow } from './useRowVirtualizer';
import { useColumnWindow } from './useColumnWindow';

export interface PlainTableBodyProps {
  rows: TableRow[];
  ctx: PlainTableRowContext;
  /** Render only the rows near the viewport. */
  virtualize: boolean;
  /** Render only the columns near the viewport (clipped rows only, see useColumnWindow). */
  virtualizeColumns: boolean;
  /** Data column indexes kept rendered while scrolled away (focused, editing). */
  keepColumns: readonly number[];
  /** Changes when the columns' order or set changes. */
  columnsKey: string;
  scrollRef: React.RefObject<HTMLElement | null>;
  /** Whether the table scrolls in its own container rather than with the page. */
  constrained: boolean;
  /** Row indexes kept rendered while off screen (focused, active, editing). */
  keepIndexes: readonly number[];
  getItemKey: (index: number) => string | number;
  /** Receives the virtualizer's controls (scrollToIndex, pageSize…) for keyboard moves. */
  windowRef: React.MutableRefObject<RowWindow | null>;
  selection: SelectionState;
  expandedDetailRows: Set<number>;
  editingCell: EditingCell | null;
  ariaRowIndexes: number[];
}

export function PlainTableBody({
  rows,
  ctx,
  virtualize,
  virtualizeColumns,
  keepColumns,
  columnsKey,
  scrollRef,
  constrained,
  keepIndexes,
  getItemKey,
  windowRef,
  selection,
  expandedDetailRows,
  editingCell,
  ariaRowIndexes,
}: PlainTableBodyProps) {
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const rowWindow = useRowVirtualizer({
    enabled: virtualize,
    count: rows.length,
    scrollRef,
    bodyRef,
    constrained,
    keepIndexes,
    getItemKey,
  });
  useLayoutEffect(() => {
    windowRef.current = rowWindow;
  });
  useLayoutEffect(
    () => () => {
      windowRef.current = null;
    },
    [windowRef],
  );
  // A row's measured height includes its detail row.
  const remeasureRef = useRef(rowWindow?.remeasure);
  remeasureRef.current = rowWindow?.remeasure;
  useLayoutEffect(() => {
    remeasureRef.current?.();
  }, [expandedDetailRows]);

  const renderedColumns = useColumnWindow({
    enabled: virtualizeColumns,
    scrollRef,
    bodyRef,
    columnCount: ctx.columns.length,
    leadingCells: ctx.leadingCells,
    pinnedCount: ctx.pinnedCount,
    keepColumns,
    columnsKey,
  });

  const measureRow = rowWindow?.measureRow;
  const rowCtx = useMemo(
    () => (measureRow || renderedColumns ? { ...ctx, measureRow, renderedColumns: renderedColumns ?? undefined } : ctx),
    [ctx, measureRow, renderedColumns],
  );
  const colSpan = ctx.columns.length + ctx.leadingCells;
  const spacer = (height: number, key?: string) => (
    <tr key={key} aria-hidden="true" className="wcdv-spacer-tr" {...{ [GRID_SPACER_ATTR]: '' }}>
      <td colSpan={colSpan} style={{ height, padding: 0, border: 0 }} />
    </tr>
  );

  return (
    <tbody ref={bodyRef}>
      {(rowWindow?.items ?? rows.map((_, index) => ({ index, gapBefore: 0 }))).map(({ index: rowIdx, gapBefore }) => {
        const row = rows[rowIdx];
        return (
          <Fragment key={row.rowId ?? row.rowNum}>
            {gapBefore > 0 && spacer(gapBefore)}
            <PlainTableRow
              ctx={rowCtx}
              row={row}
              rowIdx={rowIdx}
              ariaRowIndex={ariaRowIndexes[rowIdx]}
              isActive={selection.activeRow === row.rowNum}
              isSelected={selection.selectedRows.has(row.rowNum)}
              isExpanded={ctx.hasDetailRows && expandedDetailRows.has(row.rowNum)}
              edit={editingCell?.rowNum === row.rowNum ? editingCell : null}
            />
          </Fragment>
        );
      })}
      {rowWindow && rowWindow.gapAfter > 0 && spacer(rowWindow.gapAfter, 'wcdv-spacer-end')}
    </tbody>
  );
}
