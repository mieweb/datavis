import { expect, test, type Locator, type Page } from '@playwright/test';

import { getState, gotoHarness, runAction, runActionWithArg } from './helpers';

/**
 * Keyboard grid navigation (useGridNavigation) across the table renderers:
 * a single Tab stop with roving focus, arrow/Home/End/Page movement, header
 * actions (sort, filter, context menu) and focus restoration.
 */

const grid = (page: Page) => page.locator('table[data-grid-nav]');

/** Focus the grid's single Tab stop. */
async function focusGrid(page: Page) {
  const stops = grid(page).locator('[tabindex="0"]');
  await expect(stops).toHaveCount(1);
  await stops.focus();
}

/** Text and ARIA position of the focused cell. */
function focusedCell(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLTableCellElement;
    return {
      tag: el.tagName,
      text: el.textContent?.trim() ?? '',
      rowIndex: el.closest('tr')?.getAttribute('aria-rowindex') ?? null,
      cellIndex: el.cellIndex,
    };
  });
}

async function press(page: Page, ...keys: string[]) {
  for (const key of keys) await page.keyboard.press(key);
}

/** aria-rowindex values in DOM order, and the declared aria-rowcount. */
async function ariaRows(table: Locator) {
  return table.evaluate((el: HTMLTableElement) => ({
    count: Number(el.getAttribute('aria-rowcount')),
    indexes: Array.from(el.rows, (row) => Number(row.getAttribute('aria-rowindex'))),
  }));
}

test.describe('Keyboard grid navigation — plain table', () => {
  test('arrow keys, Home/End and Ctrl+Home/End move a single roving tab stop', async ({ page }) => {
    await gotoHarness(page);
    await focusGrid(page);
    expect(await focusedCell(page)).toMatchObject({ tag: 'TH', text: 'ID', rowIndex: '1' });

    await press(page, 'ArrowDown', 'ArrowDown', 'ArrowRight');
    expect(await focusedCell(page)).toMatchObject({ tag: 'TD', text: 'Bob Smith', rowIndex: '3', cellIndex: 1 });
    await expect(grid(page).locator('[tabindex="0"]')).toHaveCount(1);

    await press(page, 'End');
    expect(await focusedCell(page)).toMatchObject({ rowIndex: '3', cellIndex: 7 });
    await press(page, 'Home');
    expect(await focusedCell(page)).toMatchObject({ rowIndex: '3', cellIndex: 0 });

    // j/k remain aliases for down/up
    await press(page, 'k');
    expect(await focusedCell(page)).toMatchObject({ rowIndex: '2' });

    await press(page, 'Control+End');
    const { count } = await ariaRows(grid(page));
    expect(await focusedCell(page)).toMatchObject({ rowIndex: String(count) });
    await press(page, 'Control+Home');
    expect(await focusedCell(page)).toMatchObject({ tag: 'TH', text: 'ID' });
  });

  test('moving to a row selects it and Escape clears the selection', async ({ page }) => {
    await gotoHarness(page);
    await focusGrid(page);
    await press(page, 'ArrowDown', 'ArrowDown');
    await expect.poll(async () => (await getState(page)).selectedRows).toEqual([1]);
    await press(page, 'Shift+ArrowDown');
    await expect.poll(async () => (await getState(page)).selectedRows).toEqual([1, 2]);
    await press(page, 'Escape');
    await expect.poll(async () => (await getState(page)).selectedRows).toEqual([]);
  });

  test('Enter sorts from a header cell and Shift+F10 opens a keyboard-operable column menu', async ({ page }) => {
    await gotoHarness(page);
    await focusGrid(page);
    await press(page, 'ArrowRight', 'Enter');
    await expect.poll(async () => (await getState(page)).sort).toEqual({ vertical: [{ field: 'name', dir: 'ASC' }] });
    expect(await focusedCell(page)).toMatchObject({ tag: 'TH', text: 'Name' });

    await press(page, 'Shift+F10');
    const menu = page.getByRole('menu', { name: 'Column options' });
    await expect(menu).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Sort Ascending' })).toBeFocused();
    await press(page, 'ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Sort Descending' })).toBeFocused();
    await press(page, 'Enter');
    await expect(menu).toBeHidden();
    await expect.poll(async () => (await getState(page)).sort).toEqual({ vertical: [{ field: 'name', dir: 'DESC' }] });
    expect(await focusedCell(page)).toMatchObject({ tag: 'TH', text: 'Name' });
  });

  test('Alt+ArrowDown opens the header filter and Escape returns focus to the header', async ({ page }) => {
    await gotoHarness(page);
    await focusGrid(page);
    await press(page, 'ArrowRight', 'Alt+ArrowDown');
    await expect(page.getByLabel('Search options')).toBeFocused();
    await press(page, 'Escape');
    await expect.poll(() => focusedCell(page)).toMatchObject({ tag: 'TH', text: 'Name' });
  });

  test('Space toggles the row checkbox; Enter moves into the cell and Escape back out', async ({ page }) => {
    await gotoHarness(page, 'checkbox');
    await focusGrid(page);
    await press(page, 'ArrowDown', 'ArrowRight', 'Space', 'ArrowDown', 'Space');
    await expect.poll(async () => (await getState(page)).selectedRows).toEqual([0, 1]);

    await press(page, 'Home', 'Enter');
    const checkbox = page.getByRole('checkbox', { name: 'Select row' }).nth(1);
    await expect(checkbox).toBeFocused();
    await press(page, 'Escape');
    expect(await focusedCell(page)).toMatchObject({ tag: 'TD', rowIndex: '3', cellIndex: 0 });
  });

  test('Shift+Tab leaves the grid and Tab returns to the last focused cell', async ({ page }) => {
    await gotoHarness(page);
    await focusGrid(page);
    await press(page, 'ArrowDown', 'ArrowRight', 'Shift+Tab');
    await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('table')))).toBe(false);
    await press(page, 'Tab');
    expect(await focusedCell(page)).toMatchObject({ tag: 'TD', rowIndex: '2', cellIndex: 1 });
  });

  test('aria-rowindex runs 1..aria-rowcount across header, body and footer', async ({ page }) => {
    await gotoHarness(page);
    const { count, indexes } = await ariaRows(grid(page));
    expect(indexes).toEqual(Array.from({ length: count }, (_, i) => i + 1));
  });
});

test.describe('Keyboard grid navigation — grouped and pivot tables', () => {
  test('group detail: Space toggles a group from the keyboard', async ({ page }) => {
    await gotoHarness(page);
    await runActionWithArg(page, ['department'], (fields) => window.__wcdv!.actions.setGroup(fields));
    await expect(page.locator('table[role="treegrid"]')).toBeVisible();
    await focusGrid(page);
    await press(page, 'ArrowDown', 'ArrowRight');
    const groupRow = page.locator('tr.wcdv-group-header').first();
    await expect(groupRow).toHaveAttribute('aria-expanded', 'true');
    await press(page, 'Space');
    await expect(groupRow).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(async () => (await focusedCell(page)).text).toContain('Design');
  });

  test('group summary: header Enter sorts and rows are reachable', async ({ page }) => {
    await gotoHarness(page, 'default', { groupMode: 'summary' });
    await runActionWithArg(page, ['department'], (fields) => window.__wcdv!.actions.setGroup(fields));
    const table = page.locator('.wcdv-group-summary-table table[data-grid-nav]');
    await expect(table).toBeVisible();
    const { count, indexes } = await ariaRows(table);
    expect(indexes).toEqual(Array.from({ length: count }, (_, i) => i + 1));

    await focusGrid(page);
    await press(page, 'Enter');
    await expect.poll(async () => (await getState(page)).sort).toEqual({ vertical: [{ field: 'department', dir: 'ASC' }] });
    await press(page, 'Control+End');
    expect(await focusedCell(page)).toMatchObject({ rowIndex: String(count) });
  });

  test('pivot: Enter on an aggregate drills down and focus follows into the new grid', async ({ page }) => {
    await gotoHarness(page);
    await runActionWithArg(page, ['department'], (fields) => window.__wcdv!.actions.setGroup(fields));
    await runAction(page, () => {
      window.__wcdv!.actions.setAggregate([{ fn: 'count', fields: [] }]);
    });
    await runActionWithArg(page, ['active'], (fields) => window.__wcdv!.actions.setPivot(fields));
    const { count, indexes } = await ariaRows(grid(page));
    expect(indexes).toEqual(Array.from({ length: count }, (_, i) => i + 1));

    const state = await getState(page);
    const rowIndex = state.rowVals.findIndex((row) => row.department === 'Engineering');
    const colIndex = state.colVals.findIndex((value) => String(value) === 'true');

    await focusGrid(page);
    // Header row, then down to the Engineering row and right to the "true" column
    await press(page, ...Array(rowIndex + 1).fill('ArrowDown'), ...Array(colIndex + 1).fill('ArrowRight'));
    await expect(page.getByTestId(`pivot-aggregate-cell-${rowIndex}-${colIndex}-count`)).toBeFocused();

    await press(page, 'Enter');
    await expect.poll(async () => (await getState(page)).mode).toBe('plain');
    await expect.poll(async () => (await getState(page)).rowCount).toBe(2);
    await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('table[data-grid-nav]')))).toBe(true);
  });
});
