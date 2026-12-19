/**
 * useGridNavigation — WAI-ARIA grid keyboard navigation for a `<table>`.
 *
 * The grid is a single Tab stop (roving tabindex on the active cell). Keys
 * handled while a cell has focus:
 *
 * | Key                         | Action                                        |
 * |-----------------------------|-----------------------------------------------|
 * | Arrow keys (`j`/`k`)        | Move one cell (mirrored in right-to-left)     |
 * | Home / End                  | First / last cell in the row                  |
 * | Ctrl+Home / Ctrl+End        | First / last cell in the grid                 |
 * | PageUp / PageDown           | Move up / down by one visible page of rows    |
 * | Enter                       | Header: sort (Shift adds to sort). Body: drill |
 * |                             | down, enter the cell's control, or click row  |
 * | Space                       | Body: click the row                           |
 * | F2                          | Move focus into the cell's first control      |
 * | Alt+ArrowDown               | Header: open the column filter                |
 * | Shift+F10 / ContextMenu     | Open the cell's context menu                  |
 * | Tab / Shift+Tab             | Leave the grid                                |
 *
 * While focus is on a control inside a cell, Tab / Shift+Tab cycle through
 * that cell's controls and Escape or F2 return focus to the cell.
 *
 * Works on the rendered DOM (`table.rows` / `row.cells`) so every table
 * renderer gets the same behaviour regardless of how it builds its rows.
 */

import { useCallback, useLayoutEffect, useRef } from 'react';
import { cellAt, findCell, layoutGrid, moveInGrid, type CellGrid, type GridMove, type GridPosition } from './grid-nav';

type Cell = HTMLTableCellElement;

/** Elements that can take focus inside a cell (including tabindex=-1 controls). */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([disabled])';

/** Elements reachable with Tab when looking for the next stop outside the grid. */
const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]):not([disabled])';

/** Marker for header controls Alt+ArrowDown should open. */
export const GRID_FILTER_TRIGGER_ATTR = 'data-grid-filter-trigger';

/**
 * When a focused grid unmounts (e.g. a drill-down swaps the pivot renderer for
 * the plain one), the grid that replaces it shortly after takes focus.
 */
const FOCUS_HANDOFF_MS = 2000;
let focusHandoffAt = 0;

export interface UseGridNavigationOptions {
  /** Disable all keyboard handling (no tab stop is created). */
  enabled?: boolean;
  /**
   * Renderer-specific key handling, called before the defaults while a cell
   * (not a control inside it) has focus. Return `true` when handled.
   */
  onCellKeyDown?: (event: React.KeyboardEvent, cell: Cell) => boolean | void;
  /** Called after keyboard navigation moves focus to a different cell. */
  onCellNavigate?: (cell: Cell, previous: Cell, event: React.KeyboardEvent) => void;
  /**
   * A move landed on a column that isn't rendered (a column spacer, see
   * GRID_COL_SPACER_ATTR) at the logical `position`. Return `true` once the
   * renderer will render that column and focus its cell.
   */
  onColumnSpacer?: (spacer: Cell, position: GridPosition, from: Cell, event: React.KeyboardEvent) => boolean;
}

function isVisible(el: HTMLElement): boolean {
  return el.getClientRects().length > 0;
}

function focusablesIn(cell: Cell): HTMLElement[] {
  return Array.from(cell.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => isVisible(el) && el.getAttribute('aria-hidden') !== 'true',
  );
}

/** The cell (of *this* table, not a nested one) that contains `node`. */
function owningCell(table: HTMLTableElement, node: EventTarget | null): Cell | null {
  let el = node instanceof Element ? node.closest('td, th') : null;
  while (el) {
    if (el.closest('table') === table) return el as Cell;
    el = el.parentElement?.closest('td, th') ?? null;
  }
  return null;
}

/** Spacer rows stand in for rows a virtualized table hasn't rendered; they aren't grid rows. */
export const GRID_SPACER_ATTR = 'data-wcdv-spacer';

/**
 * Spacer cells stand in for columns a virtualized row hasn't rendered. They
 * span those columns, so the grid's columns still line up, but can't be focused.
 */
export const GRID_COL_SPACER_ATTR = 'data-wcdv-col-spacer';

function isColumnSpacer(cell: Cell | undefined): boolean {
  return Boolean(cell?.hasAttribute(GRID_COL_SPACER_ATTR));
}

/** The logical column a cell starts at, counting the columns earlier cells span. */
export function cellColumn(cell: Cell): number {
  let col = 0;
  for (let prev = cell.previousElementSibling; prev; prev = prev.previousElementSibling) {
    col += (prev as Cell).colSpan || 1;
  }
  return col;
}

/** The cell of `row` covering logical column `col`. */
export function rowCellAt(row: HTMLTableRowElement, col: number): Cell | null {
  let start = 0;
  for (const cell of Array.from(row.cells)) {
    const end = start + (cell.colSpan || 1);
    if (col < end) return cell;
    start = end;
  }
  return null;
}

function buildGrid(table: HTMLTableElement): CellGrid<Cell> {
  const rows = Array.from(table.rows)
    .filter((row) => !row.hasAttribute(GRID_SPACER_ATTR))
    .map((row) => Array.from(row.cells));
  return layoutGrid(rows, (cell) => ({ colSpan: cell.colSpan, rowSpan: cell.rowSpan }));
}

function isHeaderCell(cell: Cell): boolean {
  return cell.parentElement?.parentElement?.tagName === 'THEAD';
}

/** Rows per page: how many rows of the focused cell's height fit in the viewport. */
function pageSize(table: HTMLTableElement, cell: Cell): number {
  let viewport = window.innerHeight;
  for (let el = table.parentElement; el; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight) {
      viewport = el.clientHeight;
      break;
    }
  }
  const header = table.tHead?.offsetHeight ?? 0;
  const rowHeight = cell.parentElement?.getBoundingClientRect().height || 1;
  return Math.max(1, Math.floor((viewport - header) / rowHeight) - 1);
}

/** Keep sticky header / footer from covering a cell scrolled into view. */
export function updateScrollMargins(table: HTMLTableElement) {
  table.style.setProperty('--wcdv-grid-scroll-mt', `${table.tHead?.offsetHeight ?? 0}px`);
  table.style.setProperty('--wcdv-grid-scroll-mb', `${table.tFoot?.offsetHeight ?? 0}px`);
}

/** First Tab stop after (or last before) the table, for leaving the grid. */
function tabStopOutside(table: HTMLTableElement, backward: boolean): HTMLElement | null {
  const all = Array.from(document.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (el) => !table.contains(el) && isVisible(el),
  );
  if (backward) {
    for (let i = all.length - 1; i >= 0; i--) {
      if (all[i].compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING) return all[i];
    }
    return null;
  }
  return all.find((el) => el.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_PRECEDING) ?? null;
}

function dispatchMouse(target: Element, type: string, from: React.KeyboardEvent, rect?: DOMRect) {
  target.dispatchEvent(
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      view: window,
      shiftKey: from.shiftKey,
      ctrlKey: from.ctrlKey,
      metaKey: from.metaKey,
      altKey: from.altKey,
      clientX: rect ? rect.left + 4 : 0,
      clientY: rect ? rect.bottom : 0,
    }),
  );
}

export function keyToMove(event: React.KeyboardEvent, rtl: boolean): GridMove | null {
  const ctrl = event.ctrlKey || event.metaKey;
  if (event.altKey) return null;
  switch (event.key) {
    case 'ArrowUp':
      return ctrl ? null : 'up';
    case 'ArrowDown':
      return ctrl ? null : 'down';
    case 'k':
      return ctrl || event.shiftKey ? null : 'up';
    case 'j':
      return ctrl || event.shiftKey ? null : 'down';
    case 'ArrowLeft':
      return ctrl ? null : rtl ? 'right' : 'left';
    case 'ArrowRight':
      return ctrl ? null : rtl ? 'left' : 'right';
    case 'Home':
      return ctrl ? 'gridStart' : 'rowStart';
    case 'End':
      return ctrl ? 'gridEnd' : 'rowEnd';
    case 'PageUp':
      return 'pageUp';
    case 'PageDown':
      return 'pageDown';
    default:
      return null;
  }
}

export function useGridNavigation(
  tableRef: React.RefObject<HTMLTableElement | null>,
  { enabled = true, onCellKeyDown, onCellNavigate, onColumnSpacer }: UseGridNavigationOptions = {},
) {
  const activeCellRef = useRef<Cell | null>(null);
  /** Logical position of the active cell; keeps the column through spanning cells. */
  const positionRef = useRef<GridPosition>({ row: 0, col: 0 });
  /** Whether focus was inside the grid, so it can be restored if its cell unmounts. */
  const focusWithinRef = useRef(false);

  const activate = useCallback((cell: Cell) => {
    const previous = activeCellRef.current;
    if (previous && previous !== cell) previous.tabIndex = -1;
    cell.tabIndex = 0;
    activeCellRef.current = cell;
  }, []);

  useLayoutEffect(() => {
    const table = tableRef.current;
    return () => {
      if (table?.contains(document.activeElement)) focusHandoffAt = performance.now();
    };
  }, [tableRef]);

  // After every render, make sure exactly one live cell is the Tab stop.
  useLayoutEffect(() => {
    const table = tableRef.current;
    if (!table || !enabled) return;
    const active = activeCellRef.current;
    if (active && active.isConnected && table.contains(active)) {
      if (active.tabIndex !== 0) active.tabIndex = 0;
      return;
    }
    // The active cell was re-rendered away (sort, filter, data refresh): fall
    // back to the same logical position, clamped to the new grid.
    const grid = buildGrid(table);
    if (grid.length === 0) return;
    const row = Math.min(positionRef.current.row, grid.length - 1);
    const atPosition = cellAt(grid, { row, col: positionRef.current.col });
    const next = (isColumnSpacer(atPosition) ? undefined : atPosition) ?? cellAt(grid, { row: 0, col: 0 });
    if (!next || isColumnSpacer(next)) return;
    activate(next);
    positionRef.current = { row, col: positionRef.current.col };
    const focusLost = !document.activeElement || document.activeElement === document.body;
    const handoff = performance.now() - focusHandoffAt < FOCUS_HANDOFF_MS;
    if (focusLost && (focusWithinRef.current || handoff)) {
      focusHandoffAt = 0;
      next.focus({ preventScroll: true });
    }
  });

  const moveTo = useCallback(
    (table: HTMLTableElement, target: Cell, position: GridPosition) => {
      activate(target);
      positionRef.current = position;
      updateScrollMargins(table);
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    },
    [activate],
  );

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTableElement>) => {
      const table = tableRef.current;
      if (!table || !enabled || event.defaultPrevented) return;
      const cell = owningCell(table, event.target);
      if (!cell) return;

      // ── Focus is on a control inside the cell ──
      if (event.target !== cell) {
        if (event.key === 'Escape' || event.key === 'F2') {
          event.preventDefault();
          cell.focus();
        } else if (event.key === 'Tab') {
          const controls = focusablesIn(cell);
          const index = controls.indexOf(event.target as HTMLElement);
          const next = controls[index + (event.shiftKey ? -1 : 1)];
          event.preventDefault();
          (next ?? cell).focus();
        }
        return;
      }

      if (onCellKeyDown?.(event, cell) || event.defaultPrevented) return;

      const rtl = getComputedStyle(table).direction === 'rtl';
      const move = keyToMove(event, rtl);
      if (move) {
        event.preventDefault();
        const grid = buildGrid(table);
        const known = cellAt(grid, positionRef.current) === cell ? positionRef.current : null;
        const from = known ?? findCell(grid, cell);
        if (!from) return;
        const pos = moveInGrid(grid, from, move, move === 'pageUp' || move === 'pageDown' ? pageSize(table, cell) : 1);
        const target = cellAt(grid, pos);
        if (target && isColumnSpacer(target)) {
          // The column next to (or at the end of) the row, not the first
          // column the spacer covers.
          const col =
            move === 'left' ? from.col - 1
            : move === 'rowEnd' || move === 'gridEnd' ? grid[pos.row].length - 1
            : pos.col;
          const position = { row: pos.row, col };
          if (onColumnSpacer?.(target, position, cell, event)) positionRef.current = position;
          return;
        }
        if (target && target !== cell) {
          moveTo(table, target, pos);
          onCellNavigate?.(target, cell, event);
        } else {
          positionRef.current = from;
        }
        return;
      }

      const header = isHeaderCell(cell);
      switch (event.key) {
        case 'Enter': {
          event.preventDefault();
          // Popups opened by this key mount synchronously and listen on the
          // document; keep the same keystroke from reaching them.
          event.stopPropagation();
          if (header) {
            dispatchMouse(cell.querySelector('button, input') ?? cell, 'click', event);
          } else if (cell.hasAttribute('data-drilldown-cell')) {
            dispatchMouse(cell, 'dblclick', event);
          } else {
            const [first] = focusablesIn(cell);
            if (first) first.focus();
            else dispatchMouse(cell, 'click', event);
          }
          return;
        }
        case ' ':
          if (!header) {
            event.preventDefault();
            dispatchMouse(cell, 'click', event);
          }
          return;
        case 'F2': {
          const [first] = focusablesIn(cell);
          if (first) {
            event.preventDefault();
            first.focus();
          }
          return;
        }
        case 'ArrowDown': {
          if (!event.altKey) return;
          const trigger = header ? cell.querySelector<HTMLElement>(`[${GRID_FILTER_TRIGGER_ATTR}]`) : null;
          if (trigger) {
            event.preventDefault();
            event.stopPropagation();
            trigger.click();
          }
          return;
        }
        case 'F10':
        case 'ContextMenu':
          if (event.key === 'F10' && !event.shiftKey) return;
          event.preventDefault();
          event.stopPropagation();
          dispatchMouse(cell, 'contextmenu', event, cell.getBoundingClientRect());
          return;
        case 'Tab': {
          const outside = tabStopOutside(table, event.shiftKey);
          if (outside) {
            event.preventDefault();
            outside.focus();
          }
          return;
        }
      }
    },
    [tableRef, enabled, onCellKeyDown, onCellNavigate, onColumnSpacer, moveTo],
  );

  // Clicking or tabbing into a cell (or a control inside it) makes it active,
  // so keyboard navigation continues from where the user is.
  const onFocus = useCallback(
    (event: React.FocusEvent<HTMLTableElement>) => {
      const table = tableRef.current;
      if (!table || !enabled) return;
      focusWithinRef.current = true;
      const cell = owningCell(table, event.target);
      if (cell && cell !== activeCellRef.current) {
        activate(cell);
        positionRef.current = findCell(buildGrid(table), cell) ?? positionRef.current;
      }
    },
    [tableRef, enabled, activate],
  );

  const onBlur = useCallback(
    (event: React.FocusEvent<HTMLTableElement>) => {
      const table = tableRef.current;
      if (!table) return;
      const stillInside = event.relatedTarget instanceof Node && table.contains(event.relatedTarget);
      // A focused cell removed by a re-render keeps "focus within" so the
      // layout effect can restore focus to its replacement.
      focusWithinRef.current = stillInside || !(event.target as Node).isConnected;
    },
    [tableRef],
  );

  // Clicking a cell focuses it (without scrolling) so keyboard navigation
  // continues from there; clicks on controls inside the cell focus the control.
  const onMouseDown = useCallback(
    (event: React.MouseEvent<HTMLTableElement>) => {
      const table = tableRef.current;
      if (!table || !enabled || event.button !== 0) return;
      const cell = owningCell(table, event.target);
      if (!cell) return;
      const control = (event.target as Element).closest(FOCUSABLE);
      if (control && control !== cell && cell.contains(control)) return;
      if (!cell.hasAttribute('tabindex')) cell.tabIndex = -1;
      cell.focus({ preventScroll: true });
    },
    [tableRef, enabled],
  );

  if (!enabled) return {};
  return { onKeyDown, onFocus, onBlur, onMouseDown, 'data-grid-nav': '' } as const;
}
