/**
 * grid-nav — DOM-free layout and movement logic for keyboard grid navigation.
 *
 * Tables with `colSpan` / `rowSpan` (pivot headers, aggregate sub-columns,
 * full-width detail rows) don't map one-to-one onto `row.cells`, so cells are
 * first laid out on a logical grid using the HTML table algorithm. Movement
 * then happens in logical coordinates: the logical column is kept while
 * moving vertically through spanning cells, so leaving a full-width detail
 * row returns to the column the user came from.
 */

export interface CellSpan {
  colSpan: number;
  rowSpan: number;
}

export interface GridPosition {
  row: number;
  col: number;
}

export type GridMove =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'rowStart'
  | 'rowEnd'
  | 'gridStart'
  | 'gridEnd'
  | 'pageUp'
  | 'pageDown';

/** Logical grid: `grid[row][col]` is the cell covering that slot, if any. */
export type CellGrid<T> = (T | undefined)[][];

/** Lay out rows of cells on a logical grid, honoring row and column spans. */
export function layoutGrid<T>(rows: T[][], spanOf: (cell: T) => CellSpan): CellGrid<T> {
  const grid: CellGrid<T> = rows.map(() => []);
  rows.forEach((cells, r) => {
    let c = 0;
    for (const cell of cells) {
      while (grid[r][c] !== undefined) c++;
      const { colSpan, rowSpan } = spanOf(cell);
      const cs = Math.max(1, colSpan || 1);
      // rowSpan=0 means "to the end of the section"; treat it as 1.
      const rs = Math.max(1, Math.min(rowSpan || 1, rows.length - r));
      for (let dr = 0; dr < rs; dr++) {
        for (let dc = 0; dc < cs; dc++) grid[r + dr][c + dc] = cell;
      }
      c += cs;
    }
  });
  return grid;
}

/** First logical position covered by `cell`, or null when it isn't in the grid. */
export function findCell<T>(grid: CellGrid<T>, cell: T): GridPosition | null {
  for (let row = 0; row < grid.length; row++) {
    const col = grid[row].indexOf(cell);
    if (col !== -1) return { row, col };
  }
  return null;
}

/** Nearest occupied column at or before `col` (rows can be ragged). */
function occupiedCol<T>(cells: (T | undefined)[], col: number): number {
  for (let c = Math.min(col, cells.length - 1); c >= 0; c--) {
    if (cells[c] !== undefined) return c;
  }
  return cells.findIndex((cell) => cell !== undefined);
}

function lastOccupiedCol<T>(cells: (T | undefined)[]): number {
  return occupiedCol(cells, cells.length - 1);
}

/** Leftmost column covered by the cell at (row, col). */
function anchorCol<T>(grid: CellGrid<T>, row: number, col: number): number {
  const cell = grid[row][col];
  let c = col;
  while (c > 0 && grid[row][c - 1] === cell) c--;
  return c;
}

/** Step vertically from `row` by `step` rows, skipping slots covered by the same cell. */
function stepRow<T>(grid: CellGrid<T>, from: GridPosition, step: number): number {
  const current = grid[from.row]?.[from.col];
  const dir = Math.sign(step);
  let row = from.row;
  let remaining = Math.abs(step);
  while (remaining > 0) {
    let next = row + dir;
    // A row-spanning cell occupies several rows; skip past it in one step.
    while (next >= 0 && next < grid.length && grid[next][occupiedCol(grid[next], from.col)] === current) {
      next += dir;
    }
    if (next < 0 || next >= grid.length) break;
    row = next;
    remaining--;
  }
  return row;
}

/**
 * Compute the position after a move. The returned column is logical: it may
 * point into the middle of a spanning cell so vertical moves keep the column.
 */
export function moveInGrid<T>(
  grid: CellGrid<T>,
  from: GridPosition,
  move: GridMove,
  pageSize = 10,
): GridPosition {
  if (grid.length === 0) return from;
  const cells = grid[from.row] ?? [];
  const current = cells[from.col];

  switch (move) {
    case 'up':
    case 'down':
    case 'pageUp':
    case 'pageDown': {
      const size = move === 'up' || move === 'down' ? 1 : Math.max(1, pageSize);
      const row = stepRow(grid, from, move === 'up' || move === 'pageUp' ? -size : size);
      return { row, col: from.col };
    }
    case 'left': {
      let col = from.col - 1;
      while (col >= 0 && (cells[col] === current || cells[col] === undefined)) col--;
      return col < 0 ? from : { row: from.row, col: anchorCol(grid, from.row, col) };
    }
    case 'right': {
      let col = from.col + 1;
      while (col < cells.length && (cells[col] === current || cells[col] === undefined)) col++;
      return col >= cells.length ? from : { row: from.row, col };
    }
    case 'rowStart':
      return { row: from.row, col: Math.max(0, occupiedCol(cells, 0)) };
    case 'rowEnd':
      return { row: from.row, col: anchorCol(grid, from.row, Math.max(0, lastOccupiedCol(cells))) };
    case 'gridStart':
      return { row: 0, col: Math.max(0, occupiedCol(grid[0], 0)) };
    case 'gridEnd': {
      const row = grid.length - 1;
      return { row, col: anchorCol(grid, row, Math.max(0, lastOccupiedCol(grid[row]))) };
    }
  }
}

/** The cell at a logical position, falling back to the nearest cell to its left. */
export function cellAt<T>(grid: CellGrid<T>, pos: GridPosition): T | undefined {
  const cells = grid[pos.row];
  if (!cells) return undefined;
  const col = occupiedCol(cells, pos.col);
  return col === -1 ? undefined : cells[col];
}
