/**
 * HeaderContextMenu — Right-click context menu for table column headers.
 *
 * Replaces the legacy jquery-contextmenu with a pure React dropdown
 * positioned at the cursor via a portal.
 *
 * Supports nested submenus (one level) and checked items.
 *
 * Keyboard: focus moves to the first item on open; ArrowUp/ArrowDown,
 * Home/End move between items; ArrowRight opens a submenu and ArrowLeft or
 * Escape closes it; Escape or Tab closes the menu and focus returns to the
 * element that opened it (e.g. a grid header cell via Shift+F10).
 */

import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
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
  /** Accessible name of the menu (default "Column options") */
  label?: string;
}

/** Enabled items of `menu` itself (not of a nested submenu). */
function menuItems(menu: HTMLElement | null): HTMLElement[] {
  if (!menu) return [];
  return Array.from(
    menu.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]'),
  ).filter((item) => item.closest('[role="menu"]') === menu && !item.hasAttribute('disabled'));
}

export function HeaderContextMenu({
  open,
  position,
  items,
  onClose,
  label,
}: HeaderContextMenuProps) {
  const { t } = useTranslation();
  const menuRef = useRef<HTMLDivElement>(null);
  const [openSub, setOpenSub] = useState<string | null>(null);

  // Reset submenu when menu opens/closes
  useEffect(() => { if (!open) setOpenSub(null); }, [open]);

  // Move focus into the menu on open and hand it back to the opener on close.
  const returnFocusRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    returnFocusRef.current = document.activeElement as HTMLElement | null;
    const menu = menuRef.current;
    menuItems(menu)[0]?.focus();
    return () => {
      const opener = returnFocusRef.current;
      const active = document.activeElement;
      const focusLost = !active || active === document.body || Boolean(menu?.contains(active));
      if (opener?.isConnected && focusLost) opener.focus();
    };
  }, [open]);

  // Focus the first submenu item after keyboard-opening a submenu.
  const focusSubOnOpen = useRef(false);
  useLayoutEffect(() => {
    if (!openSub || !focusSubOnOpen.current) return;
    focusSubOnOpen.current = false;
    const sub = menuRef.current?.querySelector<HTMLElement>('[role="menu"]');
    menuItems(sub ?? null)[0]?.focus();
  }, [openSub]);

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const inSub = target.parentElement?.closest('[role="menu"]') !== menuRef.current;
    const currentMenu = target.closest<HTMLElement>('[role="menu"]');
    const list = menuItems(currentMenu);
    const index = list.indexOf(target);
    const focusAt = (i: number) => list[(i + list.length) % list.length]?.focus();
    const parentItem = () =>
      currentMenu?.parentElement?.querySelector<HTMLElement>(':scope > [aria-haspopup="menu"]');

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        focusAt(index + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        focusAt(index - 1);
        break;
      case 'Home':
        e.preventDefault();
        focusAt(0);
        break;
      case 'End':
        e.preventDefault();
        focusAt(list.length - 1);
        break;
      case 'ArrowRight':
        if (target.getAttribute('aria-haspopup') === 'menu') {
          e.preventDefault();
          if (target.getAttribute('aria-expanded') === 'true') {
            menuItems(target.parentElement?.querySelector<HTMLElement>('[role="menu"]') ?? null)[0]?.focus();
          } else {
            focusSubOnOpen.current = true;
            target.click();
          }
        }
        break;
      case 'ArrowLeft':
      case 'Escape':
        if (inSub) {
          e.preventDefault();
          e.stopPropagation();
          const parent = parentItem();
          setOpenSub(null);
          parent?.focus();
        }
        break;
      case 'Tab':
        e.preventDefault();
        onClose();
        break;
    }
  };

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
      className="fixed z-50 min-w-[180px] rounded-md border border-border bg-card py-1 shadow-lg"
      style={{ left: adjusted.x, top: adjusted.y }}
      role="menu"
      aria-label={label ?? (t('TABLE.COLUMN_OPTIONS') || 'Column options')}
      tabIndex={-1}
      onKeyDown={handleMenuKeyDown}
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
          const subOpen = openSub === item.label;
          return (
            <div
              key={item.label}
              className="relative"
              onMouseEnter={() => setOpenSub(item.label)}
              onMouseLeave={() => setOpenSub(null)}
            >
              <DisclosureButton
                className="rounded-none px-3 py-1.5 text-foreground hover:bg-muted"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={subOpen}
                onClick={() => setOpenSub(subOpen ? null : item.label)}
                indicator={item.icon ? <span className="w-4 text-center">{item.icon}</span> : undefined}
              >
                <span className="flex-1 text-left">{item.label}</span>
                <ChevronGlyphIcon className="h-3.5 w-3.5 text-muted-foreground" direction="right" />
              </DisclosureButton>
              {subOpen && (
                <div
                  className="absolute left-full top-0 z-50 min-w-[180px] rounded-md border border-border bg-card py-1 shadow-lg"
                  role="menu"
                  aria-label={item.label}
                >
                  {item.children.map((child) => {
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
