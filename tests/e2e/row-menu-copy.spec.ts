import { expect, test, type Page } from '@playwright/test';

import { gotoHarness } from './helpers';

/**
 * Row context menu and copy (Redmine #162898): caller items around the
 * built-in Copy / Copy with headers, Ctrl/Cmd+C on a focused cell, copying a
 * multi-row selection, and keyboard access with Shift+F10.
 */

declare global {
  interface Window {
    __copied?: string[];
    __wcdvMenuLog?: string[];
  }
}

const table = (page: Page) => page.locator('.wcdv-plain-table table');
const bodyRow = (page: Page, name: string) =>
  table(page)
    .locator('tbody tr[data-row-num]')
    .filter({ has: page.locator('td[data-field="name"]', { hasText: new RegExp(`^${name}$`) }) });
const cell = (page: Page, name: string, field: string) =>
  bodyRow(page, name).locator(`td[data-field="${field}"]`);
const rowMenu = (page: Page) => page.getByRole('menu', { name: 'Row options' });
const lastCopied = (page: Page) => page.evaluate(() => window.__copied?.at(-1));

test.describe('Row context menu and copy', () => {
  test.beforeEach(async ({ page }) => {
    // Record clipboard writes instead of touching the system clipboard.
    await page.addInitScript(() => {
      window.__copied = [];
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (text: string) => { window.__copied!.push(text); } },
      });
    });
    await gotoHarness(page, 'grid-ux');
  });

  test('right-click shows the caller items before Copy and Copy with headers', async ({ page }) => {
    await cell(page, 'Bob Smith', 'department').click({ button: 'right' });
    const menu = rowMenu(page);
    await expect(menu.getByRole('menuitem')).toHaveText([/Open Bob Smith/, /Copy/, /Copy with headers/]);
    await expect(menu.getByRole('menuitem').first()).toBeFocused();

    await menu.getByRole('menuitem', { name: 'Open Bob Smith' }).click();
    await expect(menu).toHaveCount(0);
    expect(await page.evaluate(() => window.__wcdvMenuLog)).toEqual(['open:Bob Smith:department']);
  });

  test('Copy copies the cell, and Copy with headers adds its header', async ({ page }) => {
    await cell(page, 'Bob Smith', 'department').click({ button: 'right' });
    await rowMenu(page).getByRole('menuitem', { name: /^Copy/ }).first().click();
    await expect.poll(() => lastCopied(page)).toBe('Marketing');
    await expect(page.getByRole('status').filter({ hasText: 'Copied cell' })).toHaveCount(1);

    await cell(page, 'Bob Smith', 'department').click({ button: 'right' });
    await rowMenu(page).getByRole('menuitem', { name: 'Copy with headers' }).click();
    await expect.poll(() => lastCopied(page)).toBe('Department\nMarketing');
  });

  test('Ctrl/Cmd+C copies the focused cell', async ({ page }) => {
    // The grid's single Tab stop starts on the first header (ID).
    await table(page).locator('[tabindex="0"]').focus();
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowRight']) await page.keyboard.press(key);
    await expect(cell(page, 'Bob Smith', 'name')).toBeFocused();

    await page.keyboard.press('ControlOrMeta+c');
    await expect.poll(() => lastCopied(page)).toBe('Bob Smith');
  });

  test('a copy from a row in a multi-row selection copies the selected rows', async ({ page }) => {
    await cell(page, 'Alice Johnson', 'name').click();
    await cell(page, 'Bob Smith', 'name').click({ modifiers: ['Shift'] });

    await cell(page, 'Bob Smith', 'name').click({ button: 'right' });
    await rowMenu(page).getByRole('menuitem', { name: 'Copy with headers' }).click();
    await expect.poll(() => lastCopied(page)).toBeTruthy();
    const lines = (await lastCopied(page))!.split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0].split('\t')).toEqual(['ID', 'Name', 'Department', 'Hire Date', 'Salary', 'Projects', 'Active', 'Manager']);
    expect(lines[1].startsWith('1\tAlice Johnson\tEngineering\t')).toBe(true);
    expect(lines[2].startsWith('2\tBob Smith\tMarketing\t')).toBe(true);
    await expect(page.getByRole('status').filter({ hasText: 'Copied 2 rows' })).toHaveCount(1);

    // A row outside the selection copies just its cell.
    await cell(page, 'Diana Prince', 'name').click({ button: 'right' });
    await rowMenu(page).getByRole('menuitem', { name: /^Copy/ }).first().click();
    await expect.poll(() => lastCopied(page)).toBe('Diana Prince');
  });

  test('Shift+F10 opens the row menu on the focused cell; Escape returns focus', async ({ page }) => {
    await table(page).locator('[tabindex="0"]').focus();
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowRight']) await page.keyboard.press(key);
    const focused = cell(page, 'Bob Smith', 'name');

    await page.keyboard.press('Shift+F10');
    await expect(rowMenu(page).getByRole('menuitem').first()).toBeFocused();
    // Open Bob Smith → Copy (the separator is skipped).
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect.poll(() => lastCopied(page)).toBe('Bob Smith');
    await expect(focused).toBeFocused();

    await page.keyboard.press('Shift+F10');
    await expect(rowMenu(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(rowMenu(page)).toHaveCount(0);
    await expect(focused).toBeFocused();
  });

  test('a row whose items are null keeps the browser menu', async ({ page }) => {
    const prevented = await cell(page, 'Frank Garcia', 'name').evaluate((td) => {
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      td.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(prevented).toBe(false);
    await expect(rowMenu(page)).toHaveCount(0);
  });
});
