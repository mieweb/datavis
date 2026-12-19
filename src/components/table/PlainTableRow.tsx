/**
 * PlainTableRow — one body row of the plain table (and its detail row),
 * memoized so a re-render of the table (scrolling a virtualized table, moving
 * the selection) only re-renders the rows whose own state changed.
 *
 * Everything shared by all rows comes through `ctx`, which PlainTable keeps
 * stable while only the scroll position changes; event handlers in it are
 * stable wrappers around the table's current handlers.
 */

import { Fragment, memo } from 'react';
import type { TFunction } from 'i18next';
import { Checkbox } from '@mieweb/ui/components/Checkbox';

import type { TableColumn, TableRow } from './types';
import type { DateFormatPreset } from './format-cell';
import { CellEditorHost, isCellEditable, type EditingCell, type StopEdit } from './useCellEditing';
import { GRID_COL_SPACER_ATTR } from './useGridNavigation';
import { cellMatchesGlobalSearch } from '../global-search/search-utils';
import { DisclosureGlyphIcon, IconButton } from '../ui';

export interface PlainTableRowContext {
  columns: TableColumn[];
  pinStyles: Map<string, React.CSSProperties>;
  pinnedCount: number;
  hasDetailRows: boolean;
  checkboxSelection: boolean;
  leadingCells: number;
  clipped: boolean;
  zebra: boolean;
  editTrigger: 'click' | 'doubleClick';
  globalSearchQuery: string;
  locale: string | undefined;
  dateFormats: Record<string, DateFormatPreset>;
  t: TFunction;
  renderCell: (row: TableRow, column: TableColumn) => { content: React.ReactNode; custom: boolean };
  getCellAlign: (column: TableColumn) => string;
  getRowClassName?: (row: TableRow) => string | undefined;
  getRowStyle?: (row: TableRow) => React.CSSProperties | undefined;
  renderDetailRow?: (row: TableRow) => React.ReactNode;
  /** Ref for virtualized rows (measures them); undefined when not virtualized. */
  measureRow?: (el: HTMLTableRowElement | null) => void;
  /**
   * Whether each column renders (column virtualization); a spacer cell spans
   * each run of the others. Undefined when every column renders.
   */
  renderedColumns?: boolean[];
  rowMenuEnabled: boolean;
  hasRowDoubleClick: boolean;
  onRowClick: (row: TableRow, event: React.MouseEvent) => void;
  onRowContextMenu: (row: TableRow, event: React.MouseEvent) => void;
  onRowDoubleClick: (row: TableRow, event: React.MouseEvent) => void;
  toggleDetailRow: (rowNum: number) => void;
  toggleRow: (rowNum: number) => void;
  startEdit: (row: TableRow, column: TableColumn) => void;
  valueOf: (row: TableRow, field: string) => unknown;
  isSaving: (rowNum: number, field: string) => boolean;
  errorOf: (rowNum: number, field: string) => string | undefined;
  reportValue: (value: unknown) => void;
  stopEdit: StopEdit;
}

export interface PlainTableRowProps {
  ctx: PlainTableRowContext;
  row: TableRow;
  /** Position in the table's rows (zebra striping, virtualizer index). */
  rowIdx: number;
  ariaRowIndex: number;
  isActive: boolean;
  isSelected: boolean;
  isExpanded: boolean;
  /** The cell being edited, when it's in this row. */
  edit: EditingCell | null;
}

export const PlainTableRow = memo(function PlainTableRow({
  ctx,
  row,
  rowIdx,
  ariaRowIndex,
  isActive,
  isSelected,
  isExpanded,
  edit,
}: PlainTableRowProps) {
  const { t, renderedColumns } = ctx;
  // Cells give their column position when some columns aren't rendered.
  const colIndex = (index: number) => (renderedColumns ? index + 1 : undefined);
  const zebraClass = ctx.zebra && rowIdx % 2 === 1 ? 'wcdv-tr-zebra bg-muted/50' : '';

  return (
    <Fragment>
      <tr
        ref={ctx.measureRow}
        data-index={ctx.measureRow ? rowIdx : undefined}
        data-row-num={row.rowNum}
        className={`wcdv-tr border-b border-border transition-colors
          ${zebraClass}
          ${isActive ? 'bg-primary-50 dark:bg-primary-900/30 ring-1 ring-inset ring-primary-200 dark:ring-primary-700' : ''}
          ${isSelected && !isActive ? 'bg-primary-50/50 dark:bg-primary-900/20' : ''}
          ${!isActive && !isSelected ? 'hover:bg-muted' : ''}
          ${ctx.getRowClassName?.(row) ?? ''}
        `}
        style={ctx.getRowStyle?.(row)}
        role="row"
        aria-rowindex={ariaRowIndex}
        aria-selected={isSelected}
        onClick={(e) => ctx.onRowClick(row, e)}
        onContextMenu={ctx.rowMenuEnabled ? (e) => ctx.onRowContextMenu(row, e) : undefined}
        onDoubleClick={ctx.hasRowDoubleClick ? (e) => ctx.onRowDoubleClick(row, e) : undefined}
      >
        {ctx.hasDetailRows && (
          <td
            className="wcdv-td wcdv-td-detail-toggle w-9 border-r border-border px-1 py-1 text-center align-middle"
            role="gridcell"
            aria-colindex={colIndex(0)}
            onClick={(e) => e.stopPropagation()}
          >
            <IconButton
              aria-expanded={isExpanded}
              aria-label={
                isExpanded
                  ? (t('TABLE.COLLAPSE_DETAIL') || 'Collapse row details')
                  : (t('TABLE.EXPAND_DETAIL') || 'Expand row details')
              }
              onClick={() => ctx.toggleDetailRow(row.rowNum)}
            >
              <DisclosureGlyphIcon className="h-4 w-4" expanded={isExpanded} />
            </IconButton>
          </td>
        )}
        {ctx.checkboxSelection && (
          <td
            className="wcdv-td wcdv-td-select w-9 border-r border-border px-2 py-1 text-center align-middle"
            role="gridcell"
            aria-colindex={colIndex(ctx.hasDetailRows ? 1 : 0)}
            onClick={(e) => e.stopPropagation()}
          >
            <Checkbox
              aria-label={t('TABLE.SELECT_ROW') || 'Select row'}
              checked={isSelected}
              onChange={() => ctx.toggleRow(row.rowNum)}
            />
          </td>
        )}
        {ctx.columns.map((col, colIdx) => {
          if (renderedColumns && !renderedColumns[colIdx]) {
            // The first column of each run of unrendered columns holds their spacer.
            if (colIdx > 0 && !renderedColumns[colIdx - 1]) return null;
            let span = 1;
            while (colIdx + span < ctx.columns.length && !renderedColumns[colIdx + span]) span++;
            return (
              <td
                key={`wcdv-col-spacer-${colIdx}`}
                colSpan={span}
                aria-hidden="true"
                className="wcdv-td-col-spacer"
                style={{ padding: 0, border: 0 }}
                {...{ [GRID_COL_SPACER_ATTR]: '' }}
              />
            );
          }
          const bodyPinStyle = ctx.pinStyles.get(col.field);
          const isLastPin = ctx.pinnedCount > 0 && colIdx === ctx.pinnedCount - 1;
          const isEditing = edit?.field === col.field;
          const cell = isEditing ? null : ctx.renderCell(row, col);
          const customCellMatches =
            cell?.custom
            && cellMatchesGlobalSearch(row.data, col, ctx.globalSearchQuery, {
              locale: ctx.locale,
              dateFormats: ctx.dateFormats,
            });
          const editable = isCellEditable(col, row);
          const saving = editable && ctx.isSaving(row.rowNum, col.field);
          const editError = editable ? ctx.errorOf(row.rowNum, col.field) : undefined;
          const startFromPointer = (e: React.MouseEvent) => {
            if (!editable || isEditing) return;
            e.stopPropagation();
            ctx.startEdit(row, col);
          };
          return (
            <td
              key={col.field}
              data-field={col.field}
              className={`wcdv-td border-r border-border px-2 py-1 text-sm ${ctx.getCellAlign(col)} ${
                ctx.clipped && !isEditing ? 'truncate max-w-0' : ''
              } ${col.className ?? ''}${bodyPinStyle ? ' bg-card' : ''}${isLastPin ? ' wcdv-pin-separator' : ''}${customCellMatches ? ' wcdv-search-cell-match' : ''}${editable ? ' wcdv-td-editable' : ''}${isEditing ? ' wcdv-td-editing' : ''}${saving ? ' wcdv-td-saving' : ''}${editError ? ' wcdv-td-edit-error' : ''}`}
              style={{
                width: col.width,
                minWidth: col.minWidth ?? 50,
                maxWidth: col.maxWidth,
                ...bodyPinStyle,
              }}
              role="gridcell"
              aria-colindex={colIndex(ctx.leadingCells + colIdx)}
              aria-readonly={editable ? false : undefined}
              aria-busy={saving || undefined}
              aria-invalid={editError ? true : undefined}
              title={editError}
              onClick={ctx.editTrigger === 'click' ? startFromPointer : undefined}
              onDoubleClick={ctx.editTrigger === 'doubleClick' ? startFromPointer : undefined}
            >
              {isEditing && edit ? (
                <CellEditorHost
                  row={row}
                  column={col}
                  value={ctx.valueOf(row, col.field)}
                  eventKey={edit.eventKey}
                  error={edit.error}
                  onValueChange={ctx.reportValue}
                  onStop={ctx.stopEdit}
                />
              ) : (
                cell?.content
              )}
            </td>
          );
        })}
      </tr>
      {isExpanded && ctx.renderDetailRow && (
        <tr className="wcdv-detail-tr border-b border-border" role="row" aria-rowindex={ariaRowIndex + 1}>
          <td
            className="wcdv-detail-td bg-muted/50 px-3 py-2"
            colSpan={ctx.columns.length + ctx.leadingCells}
            role="gridcell"
          >
            {ctx.renderDetailRow(row)}
          </td>
        </tr>
      )}
    </Fragment>
  );
});
