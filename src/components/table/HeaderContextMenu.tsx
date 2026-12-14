/**
 * HeaderContextMenu — Right-click context menu for table column headers.
 *
 * Replaces the legacy jquery-contextmenu with a pure React dropdown
 * positioned at the cursor via a portal.
 *
 * Supports nested submenus (one level) and checked items.
 */

import { useAnchoredPosition } from '@mieweb/ui/hooks';
import { useState, useEffect, useLayoutEffect, useRef, useCallback, type KeyboardEvent as MenuKeyEvent } from 'react';
import type { ContextMenuItem } from './types';
import { useTranslation } from 'react-i18next';
import { ChevronGlyphIcon, DisclosureButton, MenuAction } from '../ui';

export interface HeaderContextMenuProps {
  /** Whether the menu is visible */
  open: boolean;
  /** Screen position */
  position: { x: number; y: number };
  /** Menu items */
  items: ContextMenuItem[];
  /** Close callback */
  onClose: () => void;
}

function menuOptions(menu: HTMLDivElement | null) {
  return Array.from(menu?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)') ?? [])
    .filter(option => option.closest('[role="menu"]') === menu);
}

function navigateMenu(event: MenuKeyEvent<HTMLDivElement>) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  const items = menuOptions(event.currentTarget);
  if (!items.length) return;
  const current = items.findIndex(node => node === document.activeElement);
  const delta = event.key === 'ArrowUp' ? -1 : 1;
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
    : (current + delta + items.length) % items.length;
  items[next].focus();
}

export function HeaderContextMenu({
  open,
  position,
  items,
  onClose,
}: HeaderContextMenuProps) {
  const { t } = useTranslation();
  const menuRef = useRef<HTMLDivElement>(null);
  const [openSub, setOpenSub] = useState<string | null>(null);

  // Reset submenu when menu opens/closes
  useEffect(() => { if (!open) setOpenSub(null); }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    const menu = menuRef.current;
    menuOptions(menu)[0]?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected &&
          (menu?.contains(document.activeElement) || document.activeElement === document.body)) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [open]);

  // Close on click outside or Escape
  useEffect(() => {
    if (!open) return;

    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  // Keep menu within viewport
  const getAdjustedPosition = useCallback(() => {
    const menuWidth = 200;
    const menuHeight = items.length * 36;
    const x = Math.min(position.x, window.innerWidth - menuWidth - 8);
    const y = Math.min(position.y, window.innerHeight - menuHeight - 8);
    return { x: Math.max(8, x), y: Math.max(8, y) };
  }, [position, items.length]);

  if (!open) return null;

  const adjusted = getAdjustedPosition();

  return (
    <div
      ref={menuRef}
      tabIndex={-1}
      onKeyDown={navigateMenu}
      className="fixed z-50 max-h-[calc(100dvh-16px)] min-w-[180px] overflow-auto rounded-md border border-border bg-card py-1 shadow-lg"
      style={{ left: adjusted.x, top: adjusted.y }}
      role="menu"
      aria-label={t('TABLE.COLUMN_OPTIONS') || 'Column options'}
    >
      {items.map((item, idx) => {
        if (item.separator) {
          return (
            <div
              key={`sep-${idx}`}
              className="my-1 h-px bg-muted"
              role="separator"
            />
          );
        }

        // ── Item with submenu ──
        if (item.children && item.children.length > 0) {
          return (
            <HeaderSubmenu
              key={item.label}
              item={item}
              open={openSub === item.label}
              onOpenChange={(value) => setOpenSub(value ? item.label : null)}
              onClose={onClose}
            />
          );
        }

        // ── Plain item ──
        return (
          <MenuAction
            key={item.label}
            className="rounded-none px-3 py-1.5 text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:text-muted-foreground"
            role="menuitem"
            icon={item.icon as never}
            shortcut={item.shortcut}
            disabled={item.disabled}
            onClick={() => {
              item.onClick?.();
              onClose();
            }}
          >
            {item.label}
          </MenuAction>
        );
      })}
    </div>
  );
}

function HeaderSubmenu({ item, open, onOpenChange, onClose }: {
  item: ContextMenuItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onClose: () => void;
}) {
  const { anchorRef, floatingRef, style, actualSide } = useAnchoredPosition<HTMLButtonElement, HTMLDivElement>({
    open, placement: 'bottom-start', offset: 0,
  });
  return (
    <div
      onMouseEnter={() => onOpenChange(true)}
      onMouseLeave={() => onOpenChange(false)}
    >
      <DisclosureButton
        ref={anchorRef}
        className="rounded-none px-3 py-1.5 text-foreground hover:bg-muted"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        onKeyDown={(event) => {
          if (!['ArrowRight', 'Enter', ' '].includes(event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          onOpenChange(true);
          requestAnimationFrame(() => menuOptions(floatingRef.current)[0]?.focus());
        }}
        indicator={item.icon ? <span className="w-4 text-center">{item.icon}</span> : undefined}
      >
        <span className="flex-1 text-left">{item.label}</span>
        <ChevronGlyphIcon className="h-3.5 w-3.5 text-muted-foreground" direction={actualSide === 'top' ? 'up' : 'down'} />
      </DisclosureButton>
      {open && (
        <div
          ref={floatingRef}
          tabIndex={-1}
          style={style}
          onKeyDown={(event) => {
            if (event.key === 'Escape' || event.key === 'ArrowLeft') {
              event.stopPropagation();
              onOpenChange(false);
              anchorRef.current?.focus();
              return;
            }
            navigateMenu(event);
          }}
          className="w-max min-w-[180px] overflow-auto rounded-md border border-border bg-card py-1 shadow-lg"
          role="menu"
          aria-label={item.label}
        >
          {item.children?.map((child) => {
            if (child.separator) {
              return <div key={`sub-sep-${child.label}`} className="my-1 h-px bg-muted" role="separator" />;
            }
            return (
              <MenuAction
                key={child.label}
                className="rounded-none px-3 py-1.5 text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:text-muted-foreground"
                role="menuitemradio"
                checked={child.checked ?? false}
                icon={child.icon as never}
                shortcut={child.shortcut}
                aria-checked={child.checked ?? false}
                disabled={child.disabled}
                onClick={() => {
                  child.onClick?.();
                  onClose();
                }}
              >
                {child.label}
              </MenuAction>
            );
          })}
        </div>
      )}
    </div>
  );
}
