import { describe, it, expect } from 'vitest';
import { cellAt, findCell, layoutGrid, moveInGrid, type CellSpan } from './grid-nav';

interface Cell extends Partial<CellSpan> {
  id: string;
}

const c = (id: string, colSpan = 1, rowSpan = 1): Cell => ({ id, colSpan, rowSpan });
const span = (cell: Cell): CellSpan => ({ colSpan: cell.colSpan ?? 1, rowSpan: cell.rowSpan ?? 1 });
const ids = (grid: (Cell | undefined)[][]) => grid.map((row) => row.map((cell) => cell?.id ?? '.').join(' '));

// Pivot-style table: a row-field header spanning two header rows, a column
// value spanning two aggregate sub-columns, and a full-width detail row.
const pivot = layoutGrid(
  [
    [c('Dept', 1, 2), c('Active', 2), c('Total')],
    [c('sum'), c('avg'), c('t-sum')],
    [c('Eng'), c('1'), c('2'), c('3')],
    [c('detail', 4)],
    [c('Ops'), c('4'), c('5'), c('6')],
  ],
  span,
);

const move = (from: string, ...moves: Parameters<typeof moveInGrid>[2][]) => {
  let pos = findCell(pivot, pivot.flat().find((cell) => cell?.id === from)!)!;
  for (const m of moves) pos = moveInGrid(pivot, pos, m, 2);
  return cellAt(pivot, pos)?.id;
};

describe('layoutGrid', () => {
  it('places cells around row and column spans', () => {
    expect(ids(pivot)).toEqual([
      'Dept Active Active Total',
      'Dept sum avg t-sum',
      'Eng 1 2 3',
      'detail detail detail detail',
      'Ops 4 5 6',
    ]);
  });
});

describe('moveInGrid', () => {
  it('skips the other slots of a spanning cell', () => {
    expect(move('Active', 'right')).toBe('Total');
    expect(move('Total', 'left')).toBe('Active');
    expect(move('Dept', 'down')).toBe('Eng');
    expect(move('Eng', 'up')).toBe('Dept');
  });

  it('keeps the logical column through a full-width row', () => {
    expect(move('2', 'down')).toBe('detail');
    expect(move('2', 'down', 'down')).toBe('5');
  });

  it('stops at the grid edges', () => {
    expect(move('Dept', 'left')).toBe('Dept');
    expect(move('Dept', 'up')).toBe('Dept');
    expect(move('6', 'right')).toBe('6');
    expect(move('6', 'down')).toBe('6');
  });

  it('jumps to row and grid ends', () => {
    expect(move('2', 'rowStart')).toBe('Eng');
    expect(move('Eng', 'rowEnd')).toBe('3');
    expect(move('5', 'gridStart')).toBe('Dept');
    expect(move('Dept', 'gridEnd')).toBe('6');
  });

  it('pages by the given number of rows, clamped to the grid', () => {
    expect(move('sum', 'pageDown')).toBe('detail');
    expect(move('1', 'pageDown')).toBe('4');
    expect(move('4', 'pageUp')).toBe('1');
    expect(move('1', 'pageUp')).toBe('Active');
  });
});
