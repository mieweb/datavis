/**
 * PivotTable — React table renderer for pivot mode.
 *
 * Replaces the legacy `GridTablePivot` (930 lines of jQuery DOM).
 * Shows a matrix of row-values × column-values with aggregate cells.
 */

import { useMemo, useCallback, useRef, useState } from 'react';
import type { AggregateCellFilters, BaseTableProps, PivotHeader, SortDirection } from './types';
import { findSort } from './types';
import { useIsConstrained, useViewportSticky } from './useAutoHeight';
import { useTranslation } from 'react-i18next';
import { SortIndicator } from './SortIndicator';
import { useGridNavigation } from './useGridNavigation';

// ───────────────────────────────────────────────────────────
// Types
// ───────────────────────────────────────────────────────────

/** Pivot data shape from wcdatavis ComputedView */
export interface PivotData {
  /** Row value fields */
  rowFields: string[];
  /** Column value fields */
  colFields: string[];
  /** Unique row values (each is a Record of rowField → value) */
  rowVals: Record<string, unknown>[];
  /** Unique column values */
  colVals: unknown[];
  /** The matrix: rowIdx → colIdx → aggregate values */
  matrix: Record<string, unknown>[][];
  /** Aggregate function names */
  aggFunctions: string[];
  /** Total column aggregates (one per row) */
  totalCol?: Record<string, unknown>[];
  /** Total row aggregates (one per col) */
  totalRow?: Record<string, unknown>[];
  /** Grand total */
  grandTotal?: Record<string, unknown>;
}

export interface PivotTableProps extends Omit<BaseTableProps, 'rows'> {
  /** Pivot data from view */
  pivotData: PivotData;
  /** Whether to show a total column */
  showTotalCol?: boolean;
  /** Whether to hide bottom-value aggregate results */
  hideBottomValueAggResults?: boolean;
}

// ───────────────────────────────────────────────────────────
// Component
// ───────────────────────────────────────────────────────────

export function PivotTable({
  columns,
  pivotData,
  sorts,
  features = {},
  showTotalCol = true,
  hideBottomValueAggResults = false,
  onSort,
  onAggregateCellDoubleClick,
  className = '',
}: PivotTableProps) {
  const { t } = useTranslation();
  const {
    rowFields,
    colVals,
    rowVals,
    matrix,
    aggFunctions,
    totalCol,
    totalRow,
    grandTotal,
  } = pivotData;

  // Build row-value column definitions
  const rowColumns = useMemo(
    () =>
      rowFields.map((field) => {
        const col = columns.find((c) => c.field === field);
        return {
          field,
          header: col?.header ?? field,
          width: col?.width,
          minWidth: col?.minWidth ?? 80,
        };
      }),
    [rowFields, columns],
  );

  // Build pivot column headers (colVal × aggFn)
  const pivotHeaders = useMemo<PivotHeader[]>(() => {
    const headers: PivotHeader[] = [];
    for (const colVal of colVals) {
      for (const aggFn of aggFunctions) {
        headers.push({
          colVal,
          aggFn,
          header:
            aggFunctions.length === 1
              ? String(colVal)
              : `${colVal} (${aggFn})`,
          field: `${colVal}_${aggFn}`,
        });
      }
    }
    return headers;
  }, [colVals, aggFunctions]);

  const handleSort = (field: string, additive = false) => {
    const current = findSort(sorts, field);
    const nextDir: SortDirection =
      current?.direction === 'asc' ? 'desc' : 'asc';
    onSort?.(field, nextDir, additive);
  };

  const renderAggregateValue = (value: unknown) =>
    value == null || (hideBottomValueAggResults && value === 0)
      ? ''
      : String(value);

  const [containerScrolled, setContainerScrolled] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const isConstrained = useIsConstrained(scrollRef);
  useViewportSticky(scrollRef, isConstrained, features.stickyHeaders !== false);
  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (el) setContainerScrolled(el.scrollTop > 0);
  }, []);

  const gridRef = useRef<HTMLTableElement>(null);
  const gridNavProps = useGridNavigation(gridRef, { enabled: features.keyboardNav !== false });
  // Header rows come first (two when there are aggregate sub-headers); the
  // empty-state message occupies one body row.
  const headerRowCount = aggFunctions.length > 1 ? 2 : 1;
  const ariaRowCount = headerRowCount + Math.max(rowVals.length, 1) + (totalRow ? 1 : 0);
  const colScope = aggFunctions.length > 1 ? 'colgroup' : 'col';

  return (
    <div
      className={`wcdv-pivot-table flex flex-col flex-1 min-h-0 ${className}`}
    >
      <div ref={scrollRef} className={`flex-1 min-h-0 overflow-x-auto${isConstrained ? ' overflow-y-auto' : ''}`} onScroll={handleScroll}>
        <table ref={gridRef} className="w-full border-collapse" role="grid" aria-colcount={rowColumns.length + pivotHeaders.length + (showTotalCol ? aggFunctions.length : 0)} aria-rowcount={ariaRowCount} {...gridNavProps}>
          <caption className="sr-only">{t('TABLE.CAPTION', { param0: t('CONTROL.PIVOT') }) || 'Data table: Pivot'}</caption>
          {/* Header row 1: column value groups */}
          <thead
            className={
              features.stickyHeaders !== false
                ? `${isConstrained ? 'sticky top-0' : ''} z-10 bg-muted${isConstrained && containerScrolled ? ' wcdv-thead-shadow' : ''}`
                : ''
            }
          >
            {/* Top header: row field labels + column value spans */}
            <tr aria-rowindex={1}>
              {rowColumns.map((col) => {
                const sortInfo = findSort(sorts, col.field);
                return (
                <th
                  key={col.field}
                  className="border-b border-r border-border bg-muted px-2 py-1 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground cursor-pointer hover:bg-muted"
                  style={{ width: col.width, minWidth: col.minWidth }}
                  rowSpan={aggFunctions.length > 1 ? 2 : 1}
                  role="columnheader"
                  scope="col"
                  onClick={(e) => handleSort(col.field, e.shiftKey)}
                  title={t('TABLE.SORT_MULTI_HINT') || 'Click to sort. Shift+click to add to the sort.'}
                >
                  <span className="truncate">{col.header}</span>
                  {sortInfo && (
                    <SortIndicator
                      direction={sortInfo.direction}
                      index={sortInfo.index}
                      count={sorts?.length ?? 0}
                    />
                  )}
                </th>
                );
              })}
              {colVals.map((colVal) => (
                <th
                  key={String(colVal)}
                  className="border-b border-r border-border bg-primary-50 dark:bg-primary-900/30 px-2 py-1 text-center text-xs font-semibold text-primary-700 dark:text-primary-300"
                  colSpan={aggFunctions.length}
                  scope={colScope}
                >
                  {String(colVal)}
                </th>
              ))}
              {showTotalCol && (
                <th
                  className="border-b border-r border-border bg-muted px-2 py-1 text-center text-xs font-semibold text-foreground"
                  colSpan={aggFunctions.length}
                  scope={colScope}
                >
                  {t('TABLE.TOTAL') || 'Total'}
                </th>
              )}
            </tr>

            {/* Sub-header: aggregate function names (if multiple) */}
            {aggFunctions.length > 1 && (
              <tr aria-rowindex={2}>
                {colVals.map((colVal) =>
                  aggFunctions.map((fn) => (
                    <th
                      key={`${colVal}_${fn}`}
                      className="border-b border-r border-border bg-primary-50/50 dark:bg-primary-900/20 px-2 py-1 text-center text-xs text-primary-600 dark:text-primary-400"
                      scope="col"
                    >
                      {fn}
                    </th>
                  )),
                )}
                {showTotalCol &&
                  aggFunctions.map((fn) => (
                    <th
                      key={`total_${fn}`}
                      className="border-b border-r border-border bg-muted px-2 py-1 text-center text-xs text-muted-foreground"
                      scope="col"
                    >
                      {fn}
                    </th>
                  ))}
              </tr>
            )}
          </thead>

          {/* Body: one row per row-value combination */}
          <tbody>
            {rowVals.length === 0 ? (
              <tr aria-rowindex={headerRowCount + 1}>
                <td
                  colSpan={
                    rowColumns.length +
                    pivotHeaders.length +
                    (showTotalCol ? aggFunctions.length : 0)
                  }
                  className="px-4 py-8 text-center text-sm text-muted-foreground"
                >
                  {t('TABLE.NO_DATA') || 'No data to display'}
                </td>
              </tr>
            ) : (
              rowVals.map((rowVal, rowIdx) => {
                const zebraClass =
                  features.zebraStripe !== false && rowIdx % 2 === 1
                    ? 'wcdv-tr-zebra bg-muted/50'
                    : '';

                return (
                  <tr
                    key={rowIdx}
                    className={`wcdv-tr border-b border-border transition-colors hover:bg-muted ${zebraClass}`}
                    role="row"
                    aria-rowindex={rowIdx + headerRowCount + 1}
                  >
                    {/* Row value cells */}
                    {rowColumns.map((col) => (
                      <th
                        key={col.field}
                        className="border-r border-border px-3 py-1.5 text-sm font-medium text-left"
                        style={{
                          width: col.width,
                          minWidth: col.minWidth,
                        }}
                        role="rowheader"
                        scope="row"
                      >
                        {String(rowVal[col.field] ?? '')}
                      </th>
                    ))}

                    {/* Data cells: matrix[rowIdx][colIdx][aggFn] */}
                    {colVals.map((colVal, colIdx) =>
                      aggFunctions.map((fn) => (
                        <td
                          key={`${colIdx}_${fn}`}
                          data-testid={`pivot-aggregate-cell-${rowIdx}-${colIdx}-${fn}`}
                          data-drilldown-cell
                          className="border-r border-border px-2 py-1.5 text-sm text-right"
                          role="gridcell"
                          onDoubleClick={(event) => {
                            const filters: AggregateCellFilters = {
                              ...rowVal,
                              ...Object.fromEntries(
                                pivotData.colFields.map((field) => [field, colVal]),
                              ),
                            };
                            onAggregateCellDoubleClick?.(filters, event);
                          }}
                        >
                          {renderAggregateValue(matrix[rowIdx]?.[colIdx]?.[fn])}
                        </td>
                      )),
                    )}

                    {/* Total column */}
                    {showTotalCol &&
                      aggFunctions.map((fn) => (
                        <td
                          key={`total_${fn}`}
                          data-testid={`pivot-row-total-cell-${rowIdx}-${fn}`}
                          data-drilldown-cell
                          className="border-r border-border bg-muted px-2 py-1.5 text-sm text-right font-medium"
                          role="gridcell"
                          onDoubleClick={(event) => onAggregateCellDoubleClick?.(rowVal, event)}
                        >
                          {renderAggregateValue(totalCol?.[rowIdx]?.[fn])}
                        </td>
                      ))}
                  </tr>
                );
              })
            )}

            {/* Total row */}
            {totalRow && (
              <tr className="bg-muted font-semibold border-t-2 border-border" aria-rowindex={ariaRowCount}>
                {rowColumns.map((col, idx) => (
                  <th
                    key={col.field}
                    className="border-r border-border px-2 py-1 text-left text-sm"
                    role="rowheader"
                    scope="row"
                  >
                    {idx === 0 ? t('TABLE.TOTAL') || 'Total' : ''}
                  </th>
                ))}
                {colVals.map((colVal, colIdx) =>
                  aggFunctions.map((fn) => (
                    <td
                      key={`total_${colIdx}_${fn}`}
                      data-testid={`pivot-column-total-cell-${colIdx}-${fn}`}
                      data-drilldown-cell
                      className="border-r border-border px-2 py-1 text-sm text-right"
                      onDoubleClick={(event) => onAggregateCellDoubleClick?.(
                        Object.fromEntries(
                          pivotData.colFields.map((field) => [field, colVal]),
                        ),
                        event,
                      )}
                    >
                      {renderAggregateValue(totalRow[colIdx]?.[fn])}
                    </td>
                  )),
                )}
                {showTotalCol &&
                  aggFunctions.map((fn) => (
                    <td
                      key={`grand_${fn}`}
                      data-testid={`pivot-grand-total-cell-${fn}`}
                      data-drilldown-cell
                      className="border-r border-border bg-muted px-2 py-1 text-sm text-right font-bold"
                      onDoubleClick={(event) => onAggregateCellDoubleClick?.({}, event)}
                    >
                      {renderAggregateValue(grandTotal?.[fn])}
                    </td>
                  ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Footer */}
      <div className="wcdv-table-footer flex items-center border-t border-border bg-muted px-3 py-1.5 text-xs text-muted-foreground">
        <span>
          {rowVals.length} {t('TABLE.ROWS') || 'rows'} × {colVals.length}{' '}
          {t('TABLE.COLUMNS') || 'columns'}
        </span>
      </div>
    </div>
  );
}
