import { expect, test, type Page } from '@playwright/test';

import type { ColumnStateEntry, DataGridHandle } from '../../src/components/grid-api';
import type { MultiSortSpec, RowData } from '../../src/components/table/types';
import { gotoHarness, runAction } from './helpers';

/**
 * Grid UX options (Redmine #162891): per-column cell tooltips, custom header
 * content and help text, renderCell with fallback to the default cell, row
 * class/style, a custom empty state and column auto-size.
 */

declare global {
  interface Window {
    __wcdvGrid?: DataGridHandle | null;
    __wcdvEvents?: {
      selectedRows: RowData[][];
      sorts: MultiSortSpec[];
      columnStates: ColumnStateEntry[][];
    };
  }
}

const table = (page: Page) => page.locator('.wcdv-plain-table table');
const bodyRow = (page: Page, name: string) =>
  table(page)
    .locator('tbody tr[data-row-num]')
    .filter({ has: page.locator('td[data-field="name"]', { hasText: new RegExp(`^${name}$`) }) });
const cell = (page: Page, name: string, field: string) =>
  bodyRow(page, name).locator(`td[data-field="${field}"]`);
const header = (page: Page, field: string) => table(page).locator(`th[data-field="${field}"]`);
const managerWidth = (page: Page) =>
  page.evaluate(() => window.__wcdvGrid!.getColumnState().find((c) => c.field === 'manager')?.width);

test.describe('Grid UX options', () => {
  test.beforeEach(async ({ page }) => {
    await gotoHarness(page, 'grid-ux');
  });

  test('a text cell tooltip shows on hover and only for cells that have one', async ({ page }) => {
    await cell(page, 'Bob Smith', 'name').hover();
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip).toHaveText('Reports to Alice Johnson');

    // Alice has no manager, so her tooltip callback returns null.
    await cell(page, 'Alice Johnson', 'name').hover();
    await expect(tooltip).toHaveCount(0);

    await page.mouse.move(0, 0);
    await expect(tooltip).toHaveCount(0);
  });

  test('a rich cell tooltip renders without the bubble chrome', async ({ page }) => {
    await cell(page, 'Bob Smith', 'department').hover();
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip.getByTestId('rich-cell-tooltip')).toHaveText('Team: Marketing');
    await expect(tooltip).toHaveClass(/wcdv-tooltip-bare/);
    await expect(tooltip).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  });

  test('keyboard focus on a cell shows its tooltip and describes the cell with it', async ({ page }) => {
    // The grid's single Tab stop starts on the first header (ID).
    await table(page).locator('[tabindex="0"]').focus();
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowRight']) await page.keyboard.press(key);

    const focused = cell(page, 'Bob Smith', 'name');
    await expect(focused).toBeFocused();
    await expect(page.getByRole('tooltip')).toHaveText('Reports to Alice Johnson');
    await expect(focused).toHaveAccessibleDescription('Reports to Alice Johnson');

    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await expect(focused).not.toHaveAttribute('aria-describedby');
  });

  test('the table follows column changes made after it mounts', async ({ page }) => {
    await page.getByRole('button', { name: 'Revise Name column' }).click();
    await expect(header(page, 'name')).toHaveAccessibleName('Full name');

    await cell(page, 'Bob Smith', 'name').hover();
    await expect(page.getByRole('tooltip')).toHaveText('Revised tooltip');
  });

  test('custom header content keeps sorting and the column name', async ({ page }) => {
    const department = header(page, 'department');
    await expect(department.getByTestId('department-header')).toBeVisible();
    await expect(department).toHaveAccessibleName('Department');
    // The sort indicator stays on the label's line, as in a plain header.
    const sortButtonHeight = (field: string) =>
      header(page, field).getByRole('button').first().evaluate((el) => el.getBoundingClientRect().height);
    expect(await sortButtonHeight('department')).toBeLessThan((await sortButtonHeight('salary')) + 6);

    await department.getByRole('button').first().click();
    await expect(department).toHaveAttribute('aria-sort', 'ascending');
    await expect(department.getByRole('button').first()).toHaveAccessibleName('Department Sorted ascending');
  });

  test('a column description is the header tooltip and its accessible description', async ({ page }) => {
    const name = header(page, 'name');
    await expect(name).toHaveAccessibleDescription('Full legal name');
    await expect(name.getByRole('button').first()).not.toHaveAttribute('title');

    await name.hover();
    await expect(page.getByRole('tooltip')).toHaveText('Full legal name');
  });

  test('renderCell and formatCell fall back to the default cell when they return undefined', async ({ page }) => {
    await expect(cell(page, 'Alice Johnson', 'department')).toHaveText('ENG');
    await expect(cell(page, 'Bob Smith', 'department')).toHaveText('Marketing');
    await expect(cell(page, 'Alice Johnson', 'empId')).toHaveText('#1');
    // Not handled by either renderer: the default date formatting applies.
    await expect(cell(page, 'Alice Johnson', 'hireDate')).not.toHaveText('');
    await expect(cell(page, 'Bob Smith', 'manager')).toHaveText('Alice Johnson');
  });

  test('row class and style apply per row', async ({ page }) => {
    await expect(bodyRow(page, 'Charlie Brown')).toHaveClass(/harness-inactive-row/);
    await expect(bodyRow(page, 'Charlie Brown')).toHaveCSS('font-style', 'italic');
    await expect(bodyRow(page, 'Bob Smith')).not.toHaveClass(/harness-inactive-row/);
  });

  test('the custom empty state replaces the no-data message and knows about filters', async ({ page }) => {
    await runAction(page, () => {
      window.__wcdv!.actions.setFilter({ name: { $eq: 'Nobody' } });
    });
    await expect(page.getByTestId('custom-empty-state')).toHaveText('No employees match these filters');
    await expect(table(page)).not.toContainText('No data to display');
  });

  test('double-clicking a resize handle fits the column to its content', async ({ page }) => {
    await header(page, 'manager').getByRole('separator').dblclick();

    await expect.poll(() => managerWidth(page)).toBeGreaterThan(80);
    const fitted = (await managerWidth(page))!;
    // Widest manager name plus the cell's padding and border.
    const widest = await table(page).evaluate((el) => {
      const range = document.createRange();
      return Math.max(...[...el.querySelectorAll<HTMLElement>('td[data-field="manager"]')].map((td) => {
        range.selectNodeContents(td);
        const style = getComputedStyle(td);
        return range.getBoundingClientRect().width
          + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
          + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
      }));
    });
    expect(fitted).toBeGreaterThanOrEqual(Math.floor(widest));
    expect(fitted).toBeLessThan(200);
    // The header (label, sort and filter controls) is measured too: its label isn't cut off.
    const label = header(page, 'manager').locator('button span.truncate').first();
    expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect
      .poll(() => page.evaluate(() => window.__wcdvEvents!.columnStates.at(-1)?.find((c) => c.field === 'manager')?.width))
      .toBe(fitted);
  });

  test('autoSizeColumns fits columns from page code', async ({ page }) => {
    await page.evaluate(() => window.__wcdvGrid!.autoSizeColumns(['manager']));
    await expect.poll(() => managerWidth(page)).toBeGreaterThan(80);

    const before = await page.evaluate(() => window.__wcdvGrid!.getColumnState());
    await page.evaluate(() => window.__wcdvGrid!.autoSizeColumns());
    const after = await page.evaluate(() => window.__wcdvGrid!.getColumnState());
    expect(after.every((entry) => entry.hidden || typeof entry.width === 'number')).toBe(true);
    expect(after.find((c) => c.field === 'manager')?.width).toBe(
      before.find((c) => c.field === 'manager')?.width,
    );
  });
});
