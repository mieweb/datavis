/**
 * Column auto-size — measures the natural (unwrapped) width of a column's
 * rendered header and cells, for double-clicking a resize handle and the
 * grid handle's `autoSizeColumns`.
 */

const PROBE_STYLE =
  'position:absolute;top:0;left:0;visibility:hidden;pointer-events:none;white-space:nowrap;';

/** Font properties the clone needs to measure like the original cell. */
const FONT_PROPERTIES = [
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'letter-spacing',
  'text-transform',
] as const;

function horizontalChrome(style: CSSStyleDeclaration): number {
  return (
    parseFloat(style.paddingLeft) +
    parseFloat(style.paddingRight) +
    parseFloat(style.borderLeftWidth) +
    parseFloat(style.borderRightWidth)
  ) || 0;
}

/**
 * Widest natural width in pixels of the `data-field` header and cells for
 * `field` in `table`, or `null` when none are rendered. Only rendered rows
 * are measured.
 */
export function measureColumnWidth(table: HTMLTableElement, field: string): number | null {
  const selector = `[data-field="${CSS.escape(field)}"]`;
  const cells = Array.from(
    table.querySelectorAll<HTMLTableCellElement>(
      `:scope > thead > tr > th${selector}, :scope > tbody > tr > td${selector}`,
    ),
  );
  const host = table.parentElement;
  if (cells.length === 0 || !host) return null;

  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = PROBE_STYLE;
  const boxes = cells.map((cell) => {
    const style = getComputedStyle(cell);
    const box = document.createElement('div');
    box.style.cssText = 'display:inline-block;width:max-content;';
    for (const prop of FONT_PROPERTIES) box.style.setProperty(prop, style.getPropertyValue(prop));
    // The resize handle is absolutely positioned and adds no width.
    cell.childNodes.forEach((node) => box.appendChild(node.cloneNode(true)));
    probe.appendChild(box);
    return { box, chrome: horizontalChrome(style) };
  });
  host.appendChild(probe);
  const widest = boxes.reduce(
    (max, { box, chrome }) => Math.max(max, box.getBoundingClientRect().width + chrome),
    0,
  );
  probe.remove();
  return Math.ceil(widest);
}

/** Clamp a measured width to a column's limits (min defaults to 50, as when resizing). */
export function clampColumnWidth(
  width: number,
  column: { minWidth?: number; maxWidth?: number },
): number {
  const min = column.minWidth ?? 50;
  const max = column.maxWidth ?? Infinity;
  return Math.min(max, Math.max(min, width));
}
