/**
 * CellTooltipLayer — one @mieweb/ui Tooltip shared by every cell and header
 * of a table. A Tooltip per cell would mount thousands of instances; this
 * layer anchors a single one over whichever element is hovered or focused,
 * and keeps its own state so the table doesn't re-render on hover.
 */

import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Tooltip } from '@mieweb/ui/components/Tooltip';

/** Hover time before a tooltip opens (AG Grid's tooltipShowDelay in Waggleline). */
export const TOOLTIP_SHOW_DELAY = 400;

/** Resolves an anchor element to its tooltip content (`null` for none). */
export type TooltipResolver = (anchor: HTMLElement) => ReactNode;

export interface TooltipOptions {
  /**
   * Add the tooltip to the anchor's `aria-describedby` while it shows
   * (default `true`). Turn off when the anchor already describes itself.
   */
  describe?: boolean;
}

export interface CellTooltipController {
  /** Pointer entered `anchor`: open after the delay, or at once when a tooltip is already showing. */
  hover(anchor: HTMLElement, resolve: TooltipResolver, options?: TooltipOptions): void;
  /** Keyboard focus reached `anchor`: open at once. */
  focus(anchor: HTMLElement, resolve: TooltipResolver, options?: TooltipOptions): void;
  hide(): void;
}

interface ActiveTooltip {
  anchor: HTMLElement;
  rect: DOMRect;
  content: ReactNode;
  describe: boolean;
}

function isEmpty(content: ReactNode): boolean {
  return content == null || content === '' || content === false;
}

export const CellTooltipLayer = forwardRef<CellTooltipController>(
  function CellTooltipLayer(_props, ref) {
    const [active, setActive] = useState<ActiveTooltip | null>(null);
    const activeRef = useRef<ActiveTooltip | null>(null);
    activeRef.current = active;
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    /** The anchor whose show delay is running. */
    const pendingRef = useRef<HTMLElement | null>(null);
    const descriptionId = `wcdv-tooltip-${useId().replace(/:/g, '')}`;

    const clearTimer = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
      pendingRef.current = null;
    };

    const open = useCallback(
      (anchor: HTMLElement, resolve: TooltipResolver, options?: TooltipOptions) => {
        clearTimer();
        if (!anchor.isConnected) return;
        const content = resolve(anchor);
        if (isEmpty(content)) {
          setActive(null);
          return;
        }
        setActive({
          anchor,
          rect: anchor.getBoundingClientRect(),
          content,
          describe: options?.describe !== false,
        });
      },
      [],
    );

    const hide = useCallback(() => {
      clearTimer();
      setActive(null);
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        hover(anchor, resolve, options) {
          // Moving between elements inside the same cell keeps its delay running.
          if (activeRef.current?.anchor === anchor || pendingRef.current === anchor) return;
          clearTimer();
          if (activeRef.current) {
            open(anchor, resolve, options);
            return;
          }
          pendingRef.current = anchor;
          timerRef.current = setTimeout(
            () => open(anchor, resolve, options),
            TOOLTIP_SHOW_DELAY,
          );
        },
        focus: open,
        hide,
      }),
      [open, hide],
    );

    // Point the anchor at the tooltip text while it shows, so focus
    // announces it, and close when the page scrolls under it.
    useEffect(() => {
      if (!active) return;
      const { anchor, describe } = active;
      const previous = anchor.getAttribute('aria-describedby');
      if (describe) {
        anchor.setAttribute(
          'aria-describedby',
          previous ? `${previous} ${descriptionId}` : descriptionId,
        );
      }
      window.addEventListener('scroll', hide, true);
      window.addEventListener('resize', hide);
      return () => {
        if (describe) {
          if (previous) anchor.setAttribute('aria-describedby', previous);
          else anchor.removeAttribute('aria-describedby');
        }
        window.removeEventListener('scroll', hide, true);
        window.removeEventListener('resize', hide);
      };
    }, [active, descriptionId, hide]);

    useEffect(() => clearTimer, []);

    if (!active || typeof document === 'undefined') return null;

    const { rect, content } = active;
    const plainText = typeof content === 'string' || typeof content === 'number';
    return createPortal(
      <div
        className="wcdv-tooltip-anchor"
        aria-hidden="true"
        style={{
          position: 'fixed',
          top: rect.top,
          // rtl-ignore -- fixed viewport coordinate of the anchor element
          left: rect.left,
          width: rect.width,
          height: rect.height,
          pointerEvents: 'none',
        }}
      >
        <Tooltip
          open
          placement="bottom"
          content={<div id={descriptionId}>{content}</div>}
          maxWidth={plainText ? 320 : 'none'}
          className={plainText ? 'whitespace-pre-line font-normal' : 'wcdv-tooltip-bare'}
        >
          <span style={{ display: 'block', width: rect.width, height: rect.height }} />
        </Tooltip>
      </div>,
      document.body,
    );
  },
);
