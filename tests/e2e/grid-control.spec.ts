import { expect, test, type Page } from '@playwright/test';

import type { ColumnStateEntry, DataGridHandle } from '../../src/components/grid-api';
import type { MultiSortSpec, RowData } from '../../src/components/table/types';
import { getState, gotoHarness, runAction } from './helpers';

/**
 * Controlling the grid from page code (DataGrid ref handle + change
 * callbacks), as the Waggleline Companies grid does: bulk actions read the
 * selected rows' data, saved views apply column state and sort, actions
 * refresh the data and clear the selection.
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

const selectedNames = (page: Page) =>
  page.evaluate(() => window.__wcdvGrid!.getSelectedRows().map((row) => row.name).sort());

const columnValues = (page: Page, header: string) =>
  page.evaluate((name) => {
    const headers = [...document.querySelectorAll('.wcdv-plain-table thead th')];
    const index = headers.findIndex((th) => th.textContent?.trim() === name);
    return [...document.querySelectorAll('.wcdv-plain-table tbody tr[data-row-num]')]
      .map((row) => (row as HTMLTableRowElement).cells[index]?.textContent ?? '');
  }, header);

const headerTexts = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll('.wcdv-plain-table thead th')]
    .map((th) => th.textContent?.trim() ?? '')
    .filter(Boolean));

test.describe('Grid control from page code', () => {
  test('getSelectedRows returns row data, including rows hidden by a filter', async ({ page }) => {
    await gotoHarness(page, 'checkbox');
    const rowCheckboxes = page.getByRole('checkbox', { name: 'Select row' });
    await rowCheckboxes.nth(0).check();
    await rowCheckboxes.nth(1).check();

    await expect.poll(() => selectedNames(page)).toEqual(['Alice Johnson', 'Bob Smith']);
    await expect
      .poll(() => page.evaluate(() => window.__wcdvEvents!.selectedRows.at(-1)!.map((row) => row.name).sort()))
      .toEqual(['Alice Johnson', 'Bob Smith']);

    // Bob (Marketing) is filtered out but stays selected for bulk actions.
    await runAction(page, () => {
      window.__wcdv!.actions.setFilter({ department: { $eq: 'Engineering' } });
    });
    await expect.poll(() => selectedNames(page)).toEqual(['Alice Johnson', 'Bob Smith']);
  });

  test('clearSelection and selectRows update the checkboxes and notify', async ({ page }) => {
    await gotoHarness(page, 'checkbox');
    const rowCheckboxes = page.getByRole('checkbox', { name: 'Select row' });
    await rowCheckboxes.nth(0).check();
    await rowCheckboxes.nth(2).check();

    await page.evaluate(() => window.__wcdvGrid!.clearSelection());
    await expect(page.locator('.wcdv-plain-table tbody input[type="checkbox"]:checked')).toHaveCount(0);
    await expect.poll(() => selectedNames(page)).toEqual([]);
    await expect.poll(() => page.evaluate(() => window.__wcdvEvents!.selectedRows.at(-1))).toEqual([]);
    await expect.poll(async () => (await getState(page)).selectedRows).toEqual([]);

    await page.evaluate(() => window.__wcdvGrid!.selectRows((row) => row.department === 'Engineering'));
    await expect(page.locator('.wcdv-plain-table tbody input[type="checkbox"]:checked')).toHaveCount(3);
    await expect.poll(() => selectedNames(page)).toEqual(['Alice Johnson', 'Charlie Brown', 'Grace Lee']);
  });

  test('setSort replaces or clears the sort and keeps header indicators in sync', async ({ page }) => {
    await gotoHarness(page, 'default');
    const salaryHeader = page.getByRole('columnheader', { name: 'Salary', exact: true });
    const nameHeader = page.getByRole('columnheader', { name: 'Name', exact: true });

    await runAction(page, () => {
      window.__wcdvGrid!.setSort([{ field: 'name', direction: 'desc' }]);
    });
    await expect(nameHeader).toHaveAttribute('aria-sort', 'descending');
    await expect.poll(() => columnValues(page, 'Name').then((names) => names[0])).toBe('Hank Wilson');

    await runAction(page, () => {
      window.__wcdvGrid!.setSort([{ field: 'salary', direction: 'asc' }]);
    });
    await expect(salaryHeader).toHaveAttribute('aria-sort', 'ascending');
    await expect(nameHeader).not.toHaveAttribute('aria-sort', 'descending');
    expect(await page.evaluate(() => window.__wcdvGrid!.getSort())).toEqual([{ field: 'salary', direction: 'asc' }]);
    expect((await getState(page)).sort).toEqual({ vertical: [{ field: 'salary', dir: 'ASC' }] });

    await runAction(page, () => {
      window.__wcdvGrid!.setSort([]);
    });
    await expect(salaryHeader).not.toHaveAttribute('aria-sort', 'ascending');
    expect((await getState(page)).sort).toBeNull();
    expect(await page.evaluate(() => window.__wcdvEvents!.sorts)).toEqual([
      [{ field: 'name', direction: 'desc' }],
      [{ field: 'salary', direction: 'asc' }],
      [],
    ]);
  });

  test('defaultSort applies on load and onSortChange reports header sorts', async ({ page }) => {
    await gotoHarness(page, 'default', { defaultSort: 'name:desc' });
    const nameHeader = page.getByRole('columnheader', { name: 'Name', exact: true });
    await expect(nameHeader).toHaveAttribute('aria-sort', 'descending');
    await expect.poll(() => columnValues(page, 'Name').then((names) => names[0])).toBe('Hank Wilson');
    expect(await page.evaluate(() => window.__wcdvGrid!.getSort())).toEqual([{ field: 'name', direction: 'desc' }]);

    await page.getByRole('columnheader', { name: 'Salary', exact: true }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Sort Descending' }).click();
    await expect
      .poll(() => page.evaluate(() => window.__wcdvEvents!.sorts.at(-1)))
      .toEqual([{ field: 'salary', direction: 'desc' }]);
  });

  test('column state can be read, applied and changed, and changes are reported', async ({ page }) => {
    await gotoHarness(page, 'default');
    const initial = await page.evaluate(() => window.__wcdvGrid!.getColumnState());
    expect(initial.map((entry) => entry.field)).toEqual([
      'empId', 'name', 'department', 'hireDate', 'salary', 'projects', 'active', 'manager',
    ]);

    // A saved view: listed columns lead in order; unknown fields are ignored.
    await page.evaluate(() => {
      window.__wcdvGrid!.applyColumnState([
        { field: 'salary', hidden: false, pinned: true, width: 180 },
        { field: 'name', hidden: false, pinned: false },
        { field: 'retired', hidden: false, pinned: false },
      ]);
      // Chained in the same tick, as a column picker might.
      window.__wcdvGrid!.setColumnsVisible(['department', 'manager'], false);
    });

    await expect.poll(() => headerTexts(page)).toEqual(['Salary', 'Name', 'ID', 'Hire Date', 'Projects', 'Active']);
    // Same as a drag resize: the preferred width (the table still fills its container).
    await expect(page.getByRole('columnheader', { name: 'Salary', exact: true })).toHaveAttribute('style', /width: 180px/);
    const applied = await page.evaluate(() => window.__wcdvGrid!.getColumnState());
    expect(applied.slice(0, 2)).toEqual([
      { field: 'salary', hidden: false, pinned: true, width: 180 },
      { field: 'name', hidden: false, pinned: false },
    ]);
    expect(applied.filter((entry) => entry.hidden).map((entry) => entry.field)).toEqual(['department', 'manager']);
    await expect
      .poll(() => page.evaluate(() => window.__wcdvEvents!.columnStates.at(-1)))
      .toEqual(applied);

    await page.evaluate(() => window.__wcdvGrid!.setColumnsVisible(['manager'], true));
    await expect.poll(() => headerTexts(page)).toContain('Manager');

    // User changes are reported too.
    await page.getByRole('columnheader', { name: 'Hire Date', exact: true }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Hide Column' }).click();
    await expect
      .poll(() => page.evaluate(() => window.__wcdvEvents!.columnStates.at(-1)!.find((entry) => entry.field === 'hireDate')?.hidden))
      .toBe(true);
  });

  test('scrollToRow reveals rows beyond the show-more limit and returns to the top', async ({ page }) => {
    await gotoHarness(page, 'large', { virtualize: 'false' });
    const rows = page.locator('.wcdv-plain-table tbody tr[data-row-num]');
    await expect(rows).toHaveCount(100);

    await page.evaluate(() => window.__wcdvGrid!.scrollToRow(1234, 'center'));
    await expect.poll(() => rows.count()).toBeGreaterThan(1234);
    await expect(rows.nth(1234)).toBeInViewport();

    await page.evaluate(() => window.__wcdvGrid!.scrollToRow(0, 'top'));
    await expect(rows.nth(0)).toBeInViewport();
    await expect(rows.nth(1234)).not.toBeInViewport();
  });

  test('refresh re-pulls the data and keeps the selection', async ({ page }) => {
    await gotoHarness(page, 'checkbox');
    await page.getByRole('checkbox', { name: 'Select row' }).nth(0).check();

    await runAction(page, () => {
      const key = Object.keys(window).filter((name) => name.startsWith('__wcdv_local_source_')).at(-1)!;
      const dataset = (window as unknown as Record<string, { data: Array<Record<string, unknown>> }>)[key];
      dataset.data = dataset.data.map((row) => ({ ...row, name: `${String(row.name)} (updated)` }));
      window.__wcdvGrid!.refresh();
    });

    await expect.poll(() => columnValues(page, 'Name').then((names) => names[0])).toBe('Alice Johnson (updated)');
    await expect(page.locator('.wcdv-loading-overlay')).toHaveCount(0);
    expect(await selectedNames(page)).toEqual(['Alice Johnson (updated)']);
  });

  test('a column compare function orders that column', async ({ page }) => {
    await gotoHarness(page, 'default', { customCompare: 'department' });
    await runAction(page, () => {
      window.__wcdvGrid!.setSort([{ field: 'department', direction: 'asc' }]);
    });
    await expect.poll(() => columnValues(page, 'Department').then((values) => [...new Set(values)]))
      .toEqual(['Marketing', 'Engineering', 'Finance', 'Design']);

    await runAction(page, () => {
      window.__wcdvGrid!.setSort([{ field: 'department', direction: 'desc' }]);
    });
    await expect.poll(() => columnValues(page, 'Department').then((values) => [...new Set(values)]))
      .toEqual(['Design', 'Finance', 'Engineering', 'Marketing']);
  });
});
