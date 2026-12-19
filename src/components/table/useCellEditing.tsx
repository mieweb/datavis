/**
 * Inline cell editing for the plain table: which cell is being edited, the
 * values shown while saves are pending, save errors, and the host that renders
 * an editor (in the cell or in a popup over it) and owns its keyboard.
 *
 * Lifecycle: start (click/double-click, Enter, F2 or typing) → the editor
 * reports values → commit (Enter, Tab, leaving the cell) runs `validate`, then
 * `onCellEdit`; Escape cancels. The new value shows while the save is pending
 * and stays until the row's data is replaced; a rejected save reverts the cell
 * and marks it with the error.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { resolveCellEditor } from './cell-editors';
import type { CellEditChange, RowData, TableColumn, TableRow } from './types';

/** Key for one cell's editing state. */
export const cellKey = (rowNum: number, field: string) => `${rowNum}\u0000${field}`;

export interface EditingCell {
  rowNum: number;
  field: string;
  eventKey: string | null;
  error?: string;
}

interface PendingValue {
  value: unknown;
  /** The row data the edit was made on; the value shows until it is replaced. */
  data: RowData;
  saving: boolean;
}

export function isCellEditable(column: TableColumn, row: TableRow): boolean {
  const { editable } = column;
  return typeof editable === 'function' ? editable(row.data) : editable === true;
}

const isBlank = (value: unknown) => value == null || value === '' || (Array.isArray(value) && value.length === 0);

function sameValue(a: unknown, b: unknown): boolean {
  if (isBlank(a) && isBlank(b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  return Object.is(a, b) || (a != null && b != null && typeof a !== 'object' && String(a) === String(b));
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  const reason = (error as { reason?: unknown } | null)?.reason;
  return typeof reason === 'string' && reason ? reason : fallback;
}

export interface StopEditOptions {
  /** Return focus to the cell afterwards (default true). */
  refocus?: boolean;
  /** Tab: move to the next (1) or previous (-1) editable cell. */
  move?: -1 | 0 | 1;
  /** Only stop if this cell is still the one being edited. */
  cell?: { rowNum: number; field: string };
  /** Drop an invalid value instead of keeping the editor open (leaving the cell). */
  discardInvalid?: boolean;
}

export type StopEdit = (cancel: boolean, options?: StopEditOptions) => boolean;

interface UseCellEditingOptions {
  rows: TableRow[];
  columns: TableColumn[];
  onCellEdit?: (change: CellEditChange) => void | Promise<void>;
  announce: (message: string) => void;
  /** The `<td>` of a cell, for returning focus after an edit. */
  getCell: (rowNum: number, field: string) => HTMLTableCellElement | null;
}

export function useCellEditing({ rows, columns, onCellEdit, announce, getCell }: UseCellEditingOptions) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<EditingCell | null>(null);
  const [pending, setPending] = useState<Map<string, PendingValue>>(() => new Map());
  const [errors, setErrors] = useState<Map<string, string>>(() => new Map());
  /** The editor's latest value; a ref so typing doesn't re-render the table. */
  const draftRef = useRef<{ value: unknown; changed: boolean }>({ value: undefined, changed: false });
  const latest = useRef({ rows, columns, editing, pending, onCellEdit });
  latest.current = { rows, columns, editing, pending, onCellEdit };

  // Drop shown values once their row's data has been replaced (the host
  // reloaded it), unless the save is still running.
  useEffect(() => {
    setPending((prev) => {
      if (prev.size === 0) return prev;
      const byNum = new Map(rows.map((r) => [r.rowNum, r]));
      let changed = false;
      const next = new Map(prev);
      for (const [key, entry] of prev) {
        const rowNum = Number(key.split('\u0000')[0]);
        if (!entry.saving && byNum.get(rowNum)?.data !== entry.data) {
          next.delete(key);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [rows]);

  const valueOf = useCallback((row: TableRow, field: string): unknown => {
    const entry = latest.current.pending.get(cellKey(row.rowNum, field));
    return entry ? entry.value : row.data[field];
  }, []);

  const stopEditRef = useRef<StopEdit | null>(null);

  const startEdit = useCallback((row: TableRow, column: TableColumn, eventKey: string | null = null) => {
    if (!isCellEditable(column, row)) return false;
    const open = latest.current.editing;
    if (open && (open.rowNum !== row.rowNum || open.field !== column.field)) {
      // Moving to another cell saves the open edit (or drops it if it's invalid).
      stopEditRef.current?.(false, { refocus: false, discardInvalid: true });
    }
    draftRef.current = { value: valueOf(row, column.field), changed: eventKey != null };
    if (eventKey != null) draftRef.current.value = eventKey;
    setErrors((prev) => {
      const key = cellKey(row.rowNum, column.field);
      if (!prev.has(key)) return prev;
      const next = new Map(prev);
      next.delete(key);
      return next;
    });
    setEditing({ rowNum: row.rowNum, field: column.field, eventKey });
    return true;
  }, [valueOf]);

  const reportValue = useCallback((value: unknown) => {
    draftRef.current = { value, changed: true };
  }, []);

  const save = useCallback(async (row: TableRow, column: TableColumn, oldValue: unknown, newValue: unknown) => {
    const key = cellKey(row.rowNum, column.field);
    const setEntry = (entry: PendingValue | null) =>
      setPending((prev) => {
        const next = new Map(prev);
        if (entry) next.set(key, entry);
        else next.delete(key);
        return next;
      });
    setEntry({ value: newValue, data: row.data, saving: true });
    try {
      await latest.current.onCellEdit?.({ row, column, field: column.field, oldValue, newValue });
      setEntry({ value: newValue, data: row.data, saving: false });
    } catch (error) {
      setEntry(null);
      const message = errorMessage(error, t('TABLE.EDIT_FAILED') || 'Could not save the change');
      setErrors((prev) => new Map(prev).set(key, message));
      announce(t('TABLE.EDIT_FAILED_ON', { param0: column.header, param1: message }) || `${column.header}: ${message}`);
    }
  }, [announce, t]);

  /** Finish the current edit. Returns false when validation keeps the editor open. */
  const stopEdit = useCallback<StopEdit>((cancel, { refocus = true, move = 0, cell, discardInvalid = false } = {}) => {
    const { editing: current, rows: currentRows, columns: currentColumns } = latest.current;
    if (!current) return true;
    // A late stop (e.g. after a blur) for a cell that is no longer being edited.
    if (cell && (cell.rowNum !== current.rowNum || cell.field !== current.field)) return true;
    const row = currentRows.find((r) => r.rowNum === current.rowNum);
    const column = currentColumns.find((c) => c.field === current.field);
    if (!row || !column) {
      setEditing(null);
      return true;
    }
    const oldValue = valueOf(row, column.field);
    const { value, changed } = draftRef.current;
    if (!cancel && changed) {
      const invalid = column.validate?.(value, row.data);
      if (invalid && discardInvalid) {
        latest.current.editing = null;
        setEditing(null);
        announce(t('TABLE.EDIT_DISCARDED', { param0: column.header, param1: invalid }) || `${column.header} not changed: ${invalid}`);
        return true;
      }
      if (invalid) {
        setEditing({ ...current, error: invalid });
        announce(invalid);
        return false;
      }
    }
    latest.current.editing = null;
    setEditing(null);
    if (!cancel && changed && !sameValue(value, oldValue)) void save(row, column, oldValue, value);

    // Tab moves on to the next (or previous) editable cell.
    let target: { row: TableRow; column: TableColumn } | null = null;
    if (move !== 0) {
      const rowIndex = currentRows.indexOf(row);
      let colIndex = currentColumns.indexOf(column);
      for (let r = rowIndex; r >= 0 && r < currentRows.length && !target; r += move) {
        const candidateRow = currentRows[r];
        for (let c = colIndex + move; c >= 0 && c < currentColumns.length; c += move) {
          if (isCellEditable(currentColumns[c], candidateRow)) {
            target = { row: candidateRow, column: currentColumns[c] };
            break;
          }
        }
        colIndex = move > 0 ? -1 : currentColumns.length;
      }
    }
    if (target) {
      // The next cell's editor takes focus itself. The cell may be off
      // screen (or only render now, in a virtualized table): bring it into view.
      const next = target;
      startEdit(next.row, next.column);
      requestAnimationFrame(() =>
        getCell(next.row.rowNum, next.column.field)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
      );
    } else if (refocus) {
      // After React removes the editor, put focus back on the cell (which
      // isn't focusable yet when the edit started from another cell's Tab).
      requestAnimationFrame(() => {
        const cell = getCell(row.rowNum, column.field);
        if (!cell) return;
        if (!cell.hasAttribute('tabindex')) cell.tabIndex = -1;
        cell.focus();
      });
    }
    return true;
  }, [announce, getCell, save, startEdit, valueOf, t]);
  stopEditRef.current = stopEdit;

  // Stable until the saving / error state changes, so memoized rows re-render then.
  const isSaving = useCallback(
    (rowNum: number, field: string) => pending.get(cellKey(rowNum, field))?.saving === true,
    [pending],
  );
  const errorOf = useCallback((rowNum: number, field: string) => errors.get(cellKey(rowNum, field)), [errors]);

  return {
    editing,
    startEdit,
    stopEdit,
    reportValue,
    valueOf,
    isSaving,
    errorOf,
    hasPending: pending.size > 0,
  };
}

// ───────────────────────────────────────────────────────────
// Editor host
// ───────────────────────────────────────────────────────────

/** Popups an editor may open that still count as inside it (e.g. the @mieweb/ui Select dropdown). */
const EDITOR_POPUP_SELECTOR = '[data-wcdv-editor-popup], [data-slot="select-dropdown"], [role="listbox"], [role="dialog"], [role="menu"]';

interface CellEditorHostProps {
  row: TableRow;
  column: TableColumn;
  value: unknown;
  eventKey: string | null;
  error?: string;
  onValueChange: (value: unknown) => void;
  onStop: (cancel: boolean, options?: StopEditOptions) => void;
}

export function CellEditorHost({ row, column, value, eventKey, error, onValueChange, onStop }: CellEditorHostProps) {
  const { t } = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  // Also held in state so fitting re-runs whenever the popup element attaches
  // (an object ref can be null when Strict Mode re-runs the effect).
  const [popupEl, setPopupEl] = useState<HTMLDivElement | null>(null);
  const attachPopup = useCallback((el: HTMLDivElement | null) => {
    popupRef.current = el;
    setPopupEl(el);
  }, []);
  const [popupRect, setPopupRect] = useState<DOMRect | null>(null);
  /** Where the popup fits in the viewport (it may flip above the cell). */
  const [popupPos, setPopupPos] = useState<{ top: number; left: number } | null>(null);
  const Editor = resolveCellEditor(column.editor);
  const errorId = `wcdv-edit-error-${row.rowNum}-${column.field}`;
  const label = t('TABLE.EDIT_CELL', { param0: column.header }) || `Edit ${column.header}`;

  useLayoutEffect(() => {
    if (!column.editorPopup) return;
    const place = () => setPopupRect(hostRef.current?.closest('td')?.getBoundingClientRect() ?? null);
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [column.editorPopup]);

  // Keep the popup on screen as it and its content (e.g. an option list) grow.
  useLayoutEffect(() => {
    const popup = popupEl;
    if (!popup || !popupRect) return;
    const fit = () => {
      const { width, height } = popup.getBoundingClientRect();
      const margin = 8;
      let top = popupRect.top;
      if (top + height > window.innerHeight - margin) top = Math.max(margin, popupRect.bottom - height);
      const left = Math.max(margin, Math.min(popupRect.left, window.innerWidth - width - margin));
      setPopupPos((prev) => (prev && prev.top === top && prev.left === left ? prev : { top, left }));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(popup);
    return () => observer.disconnect();
  }, [popupEl, popupRect]);

  const isInside = (node: Node | null) =>
    Boolean(node && (hostRef.current?.contains(node) || popupRef.current?.contains(node)
      || (node instanceof Element && node.closest(EDITOR_POPUP_SELECTOR))));

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Keep keys away from grid navigation while editing.
    e.stopPropagation();
    if (e.defaultPrevented) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      onStop(true);
    } else if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      onStop(false);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      onStop(false, { move: e.shiftKey ? -1 : 1 });
    }
  };

  const handleBlur = (e: React.FocusEvent) => {
    if (isInside(e.relatedTarget as Node | null)) return;
    // Focus may be moving into a popup the editor is about to open.
    requestAnimationFrame(() => {
      if (!isInside(document.activeElement)) {
        onStop(false, { refocus: false, discardInvalid: true, cell: { rowNum: row.rowNum, field: column.field } });
      }
    });
  };

  const editor = (
    <Editor
      {...column.editorParams}
      value={value}
      row={row.data}
      column={column}
      eventKey={eventKey}
      error={error}
      aria-label={label}
      onValueChange={onValueChange}
      stopEditing={(cancel?: boolean) => onStop(cancel === true)}
    />
  );

  return (
    <div
      ref={hostRef}
      className="wcdv-cell-editor"
      // Delegates the editor's keyboard, focus and click events.
      role="presentation"
      data-wcdv-editor=""
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {/* A popup editor waits for the cell's measurement; rendering it in the
          cell first would stretch the cell and mount the editor twice. */}
      {column.editorPopup
        ? popupRect && createPortal(
            <div
              ref={attachPopup}
              data-wcdv-editor-popup=""
              className="wcdv-cell-editor-popup fixed z-50 rounded-md border border-border bg-card p-1 shadow-lg"
              style={{
                top: popupPos?.top ?? popupRect.top,
                // rtl-ignore -- fixed viewport coordinate of the cell
                left: popupPos?.left ?? popupRect.left,
                minWidth: popupRect.width,
              }}
            >
              {editor}
              {error && <p id={errorId} className="wcdv-cell-edit-error px-1 pt-1 text-xs">{error}</p>}
            </div>,
            document.body,
          )
        : (
          <>
            {editor}
            {error && <p id={errorId} className="wcdv-cell-edit-error pt-1 text-xs">{error}</p>}
          </>
        )}
    </div>
  );
}
