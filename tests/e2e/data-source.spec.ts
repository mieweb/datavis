import { expect, test, type Page } from '@playwright/test';

/**
 * DataVisNitroSource `type="data"` / `type="function"`: rows handed over
 * directly or from a fetch callback, keyed by `rowId` (`empId`) so the
 * selection follows rows when new data reorders them.
 */

const bodyRows = (page: Page) => page.locator('.wcdv-plain-table tbody tr[data-row-num]');
const rowNamed = (page: Page, name: string) =>
  bodyRows(page).filter({ has: page.locator('td[data-field="name"]', { hasText: name }) });
const selectedNames = (page: Page) =>
  bodyRows(page).evaluateAll((rows) =>
    rows
      .filter((row) => row.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked)
      .map((row) => row.querySelector('td[data-field="name"]')?.textContent));
const names = (page: Page) =>
  page.locator('.wcdv-plain-table tbody td[data-field="name"]').allTextContents();

async function gotoDataSource(page: Page, params: Record<string, string> = {}) {
  await page.goto(`/?${new URLSearchParams({ e2e: 'data-source', ...params }).toString()}`);
  await expect(bodyRows(page).first()).toBeVisible();
}

async function select(page: Page, ...people: string[]) {
  for (const name of people) await rowNamed(page, name).getByRole('checkbox', { name: 'Select row' }).check();
}

test.describe('Data and function sources', () => {
  test('a data source keys rows by rowId, so the selection follows them', async ({ page }) => {
    await gotoDataSource(page);
    await expect(bodyRows(page)).toHaveCount(8);
    await select(page, 'Bob Smith', 'Diana Prince');

    await page.getByRole('button', { name: 'Reverse rows' }).click();
    await expect.poll(() => names(page).then((all) => all[0])).toBe('Hank Wilson');
    expect(await selectedNames(page)).toEqual(['Diana Prince', 'Bob Smith']);

    await page.getByRole('button', { name: 'Rename Bob' }).click();
    await expect(rowNamed(page, 'Robert Smith')).toHaveCount(1);
    expect(await selectedNames(page)).toEqual(['Diana Prince', 'Robert Smith']);

    await page.getByRole('button', { name: 'Remove first row' }).click();
    await expect(bodyRows(page)).toHaveCount(7);
    expect(await selectedNames(page)).toEqual(['Diana Prince', 'Robert Smith']);

    // Nothing is published on window (unlike a local source).
    expect(await page.evaluate(() => Object.keys(window).filter((k) => k.startsWith('__wcdv_local_source_')))).toEqual([]);
  });

  test('a function source re-fetches on refresh and keeps the selection', async ({ page }) => {
    await gotoDataSource(page, { source: 'function' });
    await expect(bodyRows(page)).toHaveCount(8);
    await expect(page.getByTestId('fetch-count')).toHaveText('1');
    await select(page, 'Bob Smith');

    await page.getByRole('button', { name: 'Reverse rows' }).click();
    await expect(page.getByTestId('fetch-count')).toHaveText('2');
    await expect.poll(() => names(page).then((all) => all[0])).toBe('Hank Wilson');
    expect(await selectedNames(page)).toEqual(['Bob Smith']);
    await expect(page.getByRole('status', { name: /Loading/ })).toHaveCount(0);
  });

  test('new data keeps the sort and the scroll position', async ({ page }) => {
    await gotoDataSource(page, { rows: '500' });
    const name = page.getByRole('columnheader', { name: 'Name', exact: true }).getByRole('button').first();
    await name.click();
    await name.click();
    await expect(page.getByRole('columnheader', { name: 'Name', exact: true })).toHaveAttribute('aria-sort', 'descending');

    const scroller = page.getByTestId('plain-table-scroll');
    await scroller.evaluate((el) => { el.scrollTop = 5000; });
    await expect(bodyRows(page).first()).not.toHaveAttribute('aria-rowindex', '2');
    const top = await scroller.evaluate((el) => el.scrollTop);
    const shown = await names(page);

    // Reversed data, same sorted view: the same rows at the same scroll position.
    await page.getByRole('button', { name: 'Reverse rows' }).click();
    await expect(page.getByRole('columnheader', { name: 'Name', exact: true })).toHaveAttribute('aria-sort', 'descending');
    await expect.poll(() => names(page)).toEqual(shown);
    expect(await scroller.evaluate((el) => el.scrollTop)).toBe(top);
  });
});
