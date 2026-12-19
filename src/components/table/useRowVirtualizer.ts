/**
 * useRowVirtualizer — windowed rendering for PlainTable's body rows.
 *
 * Only the rows in or near the viewport are rendered; spacer rows stand in
 * for the rest, so the scrollbar still reflects every row. Rows are measured
 * as they render, so wrapped rows and expanded detail rows can be any height.
 * The table scrolls in its own container when that is height-constrained,
 * and with the page otherwise.
 */

import { useCallback, useLayoutEffect, useState } from 'react';
import {
  defaultRangeExtractor,
  useVirtualizer,
  useWindowVirtualizer,
  type Range,
} from '@tanstack/react-virtual';

/** Starting row height before rows are measured (one line of text-sm, py-1, border). */
const ESTIMATED_ROW_HEIGHT = 33;
const OVERSCAN = 5;

export type RowScrollAlign = 'start' | 'center' | 'end' | 'auto';

export interface RowVirtualizerOptions {
  enabled: boolean;
  count: number;
  /** The table's scroll container (scrolled when `constrained`). */
  scrollRef: React.RefObject<HTMLElement | null>;
  /** The table body, to find where rows start within the scroll area. */
  bodyRef: React.RefObject<HTMLTableSectionElement | null>;
  /** Whether the table scrolls in its own container rather than with the page. */
  constrained: boolean;
  /** Rows that must stay rendered while off screen (the focused and editing rows). */
  keepIndexes: readonly number[];
  getItemKey: (index: number) => string | number;
}

export interface RowWindow {
  /** Rendered rows in index order, each with the spacer height before it (0 when adjacent). */
  items: Array<{ index: number; gapBefore: number }>;
  /** Spacer height after the last rendered row. */
  gapAfter: number;
  /** Ref for each rendered data row (needs `data-index`). */
  measureRow: (el: HTMLTableRowElement | null) => void;
  /** Re-measure the rendered rows (e.g. after a detail row opens). */
  remeasure: () => void;
  scrollToIndex: (index: number, align?: RowScrollAlign) => void;
  isRendered: (index: number) => boolean;
  /** Rows that fit in the viewport, for PageUp / PageDown. */
  pageSize: () => number;
}

/** A row's height includes its expanded detail row, which follows it. */
function measureRowWithDetail(el: Element): number {
  let height = el.getBoundingClientRect().height;
  const next = el.nextElementSibling;
  if (next?.classList.contains('wcdv-detail-tr')) height += next.getBoundingClientRect().height;
  return height;
}

/** Where the body's first row sits in the scroll area: below the header, or down the page. */
function bodyOffset(body: HTMLElement, scroller: HTMLElement | null, constrained: boolean): number {
  const top = body.getBoundingClientRect().top;
  if (constrained && scroller) return top - scroller.getBoundingClientRect().top + scroller.scrollTop;
  return top + window.scrollY;
}

export function useRowVirtualizer({
  enabled,
  count,
  scrollRef,
  bodyRef,
  constrained,
  keepIndexes,
  getItemKey,
}: RowVirtualizerOptions): RowWindow | null {
  // Where rows start in the scroll area, and the sticky header / footer
  // heights that scrolled-to rows must clear. Measured when something that
  // can move them resizes — not on every render, which would force a layout
  // per scroll frame.
  const [layout, setLayout] = useState({ margin: 0, header: 0, footer: 0 });
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!enabled || !body) return undefined;
    const table = body.closest('table');
    const measure = () => {
      const next = {
        margin: Math.round(bodyOffset(body, scrollRef.current, constrained)),
        header: table?.tHead?.offsetHeight ?? 0,
        footer: table?.tFoot?.offsetHeight ?? 0,
      };
      setLayout((prev) =>
        Math.abs(next.margin - prev.margin) >= 1 || next.header !== prev.header || next.footer !== prev.footer
          ? next
          : prev,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const el of [table, scrollRef.current, constrained ? null : document.body]) {
      if (el) observer.observe(el);
    }
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [enabled, constrained, bodyRef, scrollRef]);
  const scrollMargin = layout.margin;

  const keepKey = keepIndexes.join(',');
  const rangeExtractor = useCallback(
    (range: Range) => {
      const indexes = new Set(defaultRangeExtractor(range));
      for (const index of keepKey ? keepKey.split(',').map(Number) : []) {
        if (index >= 0 && index < range.count) indexes.add(index);
      }
      return [...indexes].sort((a, b) => a - b);
    },
    [keepKey],
  );

  const shared = {
    count,
    estimateSize: () => ESTIMATED_ROW_HEIGHT,
    overscan: OVERSCAN,
    scrollMargin,
    scrollPaddingStart: layout.header,
    scrollPaddingEnd: layout.footer,
    rangeExtractor,
    getItemKey,
    measureElement: measureRowWithDetail,
    // Re-measure in the next frame, not inside the ResizeObserver callback
    // (which would report "ResizeObserver loop completed…" errors).
    useAnimationFrameWithResizeObserver: true,
  };
  const inContainer = useVirtualizer<HTMLElement, HTMLTableRowElement>({
    ...shared,
    enabled: enabled && constrained,
    getScrollElement: () => scrollRef.current,
  });
  const inWindow = useWindowVirtualizer<HTMLTableRowElement>({
    ...shared,
    enabled: enabled && !constrained,
  });
  const virtualizer = constrained ? inContainer : inWindow;

  const remeasure = useCallback(() => {
    bodyRef.current
      ?.querySelectorAll<HTMLTableRowElement>(':scope > tr[data-index]')
      .forEach((row) => virtualizer.measureElement(row));
  }, [bodyRef, virtualizer]);

  if (!enabled) return null;

  const virtualItems = virtualizer.getVirtualItems();
  let end = scrollMargin;
  const items = virtualItems.map((item) => {
    const gapBefore = Math.max(0, item.start - end);
    end = item.end;
    return { index: item.index, gapBefore };
  });
  const rendered = new Set(items.map((item) => item.index));
  const gapAfter = Math.max(0, virtualizer.getTotalSize() + scrollMargin - end);

  return {
    items,
    gapAfter,
    measureRow: virtualizer.measureElement,
    remeasure,
    scrollToIndex: (index, align = 'auto') => virtualizer.scrollToIndex(index, { align }),
    isRendered: (index) => rendered.has(index),
    pageSize: () => {
      const viewport = virtualizer.scrollRect?.height ?? window.innerHeight;
      const average = count > 0 ? virtualizer.getTotalSize() / count : ESTIMATED_ROW_HEIGHT;
      return Math.max(1, Math.floor((viewport - layout.header - layout.footer) / average) - 1);
    },
  };
}
