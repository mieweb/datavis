/**
 * useColumnWindow — which of the plain table's columns a virtualized body
 * renders (column virtualization).
 *
 * Body rows render only the columns in or near the horizontal viewport, plus
 * pinned columns and the columns that must stay rendered (the focused and
 * editing ones); a spacer cell spans each run of the others. The header row
 * renders every column, so it alone sets the column widths and positions;
 * that only holds for clipped rows, whose cells don't size their column.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';

/** Columns rendered past each edge of the viewport. */
const OVERSCAN = 1;

export interface ColumnWindowOptions {
  enabled: boolean;
  /** The table's horizontal scroll container. */
  scrollRef: React.RefObject<HTMLElement | null>;
  /** The table body, to find the table and its header. */
  bodyRef: React.RefObject<HTMLTableSectionElement | null>;
  /** Data columns, after the leading utility cells (detail toggle, checkbox). */
  columnCount: number;
  leadingCells: number;
  /** The first `pinnedCount` columns are pinned, so always rendered. */
  pinnedCount: number;
  /** Data column indexes that stay rendered while scrolled away. */
  keepColumns: readonly number[];
  /** Changes when the columns' order or set changes, which moves them without resizing any. */
  columnsKey: string;
}

/**
 * Whether each data column renders, or `null` when every column does.
 */
export function useColumnWindow({
  enabled,
  scrollRef,
  bodyRef,
  columnCount,
  leadingCells,
  pinnedCount,
  keepColumns,
  columnsKey,
}: ColumnWindowOptions): boolean[] | null {
  /** Columns overlapping the viewport, as `first:last` (or '' before measuring). */
  const [visible, setVisible] = useState('');

  // Columns' positions come from their header cells, read each time: they
  // move without resizing (direction, reordering), and reading them while
  // handling a scroll doesn't force a layout.
  const update = useCallback(
    (sync: boolean) => {
      const scroller = scrollRef.current;
      const table = bodyRef.current?.closest('table');
      const headerRow = table?.tHead?.rows[0];
      if (!scroller || !table || !headerRow) return;
      const scrollerRect = scroller.getBoundingClientRect();
      const viewLeft = scrollerRect.left + scroller.clientLeft;
      const viewRight = viewLeft + scroller.clientWidth;
      let first = -1;
      let last = -1;
      // Pinned columns always render, and stick in view.
      for (let index = pinnedCount; index < columnCount; index++) {
        const rect = headerRow.cells[leadingCells + index]?.getBoundingClientRect();
        if (rect && rect.right > viewLeft && rect.left < viewRight) {
          if (first === -1) first = index;
          last = index;
        }
      }
      const next = first === -1 ? '' : `${first}:${last}`;
      if (sync) flushSync(() => setVisible(next));
      else setVisible(next);
    },
    [scrollRef, bodyRef, columnCount, leadingCells, pinnedCount],
  );

  // Again whenever a column or the viewport resizes, or the columns change.
  useLayoutEffect(() => {
    const headerRow = bodyRef.current?.closest('table')?.tHead?.rows[0];
    if (!enabled || !headerRow) return undefined;
    update(false);
    const observer = new ResizeObserver(() => update(false));
    Array.from(headerRow.cells).forEach((th) => observer.observe(th));
    if (scrollRef.current) observer.observe(scrollRef.current);
    return () => observer.disconnect();
  }, [enabled, bodyRef, scrollRef, columnsKey, update]);

  // Render the columns scrolled into view before the frame paints (vertical
  // scrolling in the same container leaves them as they are).
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!enabled || !scroller) return undefined;
    let scrollLeft = scroller.scrollLeft;
    const onScroll = () => {
      if (scroller.scrollLeft === scrollLeft) return;
      scrollLeft = scroller.scrollLeft;
      update(true);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, [enabled, scrollRef, update]);

  const keepKey = keepColumns.join(',');
  return useMemo(() => {
    if (!enabled || visible === '') return null;
    const [first, last] = visible.split(':').map(Number);
    const rendered = Array.from(
      { length: columnCount },
      (_, index) => index < pinnedCount || (index >= first - OVERSCAN && index <= last + OVERSCAN),
    );
    for (const index of keepKey ? keepKey.split(',').map(Number) : []) {
      if (index >= 0 && index < columnCount) rendered[index] = true;
    }
    return rendered.every(Boolean) ? null : rendered;
  }, [enabled, visible, columnCount, pinnedCount, keepKey]);
}
