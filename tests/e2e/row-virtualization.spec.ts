import { expect, test, type Page } from '@playwright/test';

import { gotoHarness } from './helpers';

/**
 * Row virtualization: plain tables with more rows than one "Show More" batch
 * render only the rows near the viewport, with spacer rows for the rest.
 * The large harness scenario has Txn IDs 100000 + row index, a Count footer,
 * and no sort, so a row's Txn ID gives its index.
 */

const ROWS = 20000;
const bodyRows = (page: Page) => page.locator('.wcdv-plain-table tbody tr[data-row-num]');
const row = (page: Page, ariaRowIndex: number) =>
  page.locator(`.wcdv-plain-table tbody tr[aria-rowindex="${ariaRowIndex}"]`);
const scroller = (page: Page) => page.getByTestId('plain-table-scroll');

async function gotoLarge(page: Page, params: Record<string, string> = {}) {
  await gotoHarness(page, 'large', { rows: String(ROWS), height: '400px', ...params });
  await expect(bodyRows(page).first()).toBeVisible();
  // The controls panel pushes the table's container below the fold.
  await scroller(page).evaluate((el) => el.scrollIntoView({ block: 'center' }));
}

/** Focus a body cell the way a click does, without the harness's row-click panel. */
async function focusCell(page: Page, ariaRowIndex: number, field: string) {
  await row(page, ariaRowIndex).locator(`td[data-field="${field}"]`).evaluate((cell: HTMLElement) => {
    cell.tabIndex = -1;
    cell.focus();
  });
}

async function focusedPosition(page: Page) {
  return page.evaluate(() => {
    const cell = document.activeElement as HTMLElement | null;
    return {
      row: Number(cell?.closest('tr')?.getAttribute('aria-rowindex')),
      field: cell?.dataset.field ?? null,
    };
  });
}

test.describe('Row virtualization', () => {
  test('renders only the rows near the viewport, with the full row count', async ({ page }) => {
    await gotoLarge(page);

    expect(await bodyRows(page).count()).toBeLessThan(60);
    await expect(page.getByRole('grid')).toHaveAttribute('aria-rowcount', String(ROWS + 2));
    await expect(page.locator('.wcdv-plain-table .wcdv-table-footer')).toContainText(`Showing ${ROWS} rows`);
    await expect(page.getByRole('button', { name: /Show More|Show All Rows/ })).toHaveCount(0);
    // Spacer rows hold the scroll height but aren't grid rows.
    await expect(page.locator('tr[data-wcdv-spacer]').first()).toHaveAttribute('aria-hidden', 'true');
  });

  test('scrolling renders the rows in view with their absolute row indexes', async ({ page }) => {
    await gotoLarge(page);

    await scroller(page).evaluate((el) => { el.scrollTop = el.scrollHeight / 2; });
    await expect(row(page, 2)).toHaveCount(0);
    // Every rendered row's aria-rowindex matches its position in the data.
    const rendered = await bodyRows(page).evaluateAll((trs) =>
      trs.map((tr) => ({
        index: Number(tr.getAttribute('aria-rowindex')),
        txnId: Number((tr as HTMLTableRowElement).cells[0].textContent!.replace(/,/g, '')),
      })));
    expect(rendered.length).toBeGreaterThan(5);
    for (const { index, txnId } of rendered) expect(index).toBe(txnId - 100000 + 2);

    await scroller(page).evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await expect(row(page, ROWS + 1)).toBeInViewport();
    await expect(row(page, ROWS + 1)).toContainText('119,999');
    expect(await bodyRows(page).count()).toBeLessThan(60);
  });

  test('page-scrolling tables (no fixed height) virtualize against the window', async ({ page }) => {
    await gotoHarness(page, 'large', { rows: String(ROWS) });
    await expect(bodyRows(page).first()).toBeVisible();
    expect(await bodyRows(page).count()).toBeLessThan(60);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(row(page, ROWS + 1)).toBeInViewport();
  });

  test('keyboard moves reach rows that are not rendered', async ({ page }) => {
    await gotoLarge(page);
    await focusCell(page, 2, 'txnDate');

    for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowDown');
    expect(await focusedPosition(page)).toEqual({ row: 42, field: 'txnDate' });
    await expect(row(page, 42)).toHaveAttribute('aria-selected', 'true');

    await page.keyboard.press('PageDown');
    const afterPage = await focusedPosition(page);
    expect(afterPage.row).toBeGreaterThan(42);
    await expect(page.locator(':focus')).toBeInViewport();

    // Ctrl+End goes to the Count footer; Up from it reaches the last data row.
    await page.keyboard.press('Control+End');
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => focusedPosition(page)).toEqual({ row: ROWS + 1, field: 'txnType' });
    await expect(page.locator(':focus')).toBeInViewport();

    // Ctrl+Home goes to the header; Down from it reaches the first data row.
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => focusedPosition(page)).toEqual({ row: 2, field: 'txnId' });
    await expect(page.locator(':focus')).toBeInViewport();
  });

  test('the focused row stays rendered while scrolled away', async ({ page }) => {
    await gotoLarge(page);
    await focusCell(page, 5, 'postDate');

    await scroller(page).evaluate((el) => { el.scrollTop = 100000; });
    // Its neighbours are gone, but the focused row is still there and focused.
    await expect(row(page, 6)).toHaveCount(0);
    await expect(row(page, 5)).toHaveCount(1);
    expect(await focusedPosition(page)).toEqual({ row: 5, field: 'postDate' });

    await page.keyboard.press('ArrowDown');
    await expect.poll(() => focusedPosition(page)).toEqual({ row: 6, field: 'postDate' });
    await expect(page.locator(':focus')).toBeInViewport();
  });

  test('scrollToRow reaches rows that are not rendered', async ({ page }) => {
    await gotoLarge(page);

    await page.evaluate(() => window.__wcdvGrid!.scrollToRow(15000, 'top'));
    await expect(row(page, 15002)).toBeInViewport();
    await expect(row(page, 15002)).toContainText('115,000');

    await page.evaluate(() => window.__wcdvGrid!.scrollToRow(0, 'top'));
    await expect(row(page, 2)).toBeInViewport();
  });

  test('an expanded detail row stays under its row and shifts later row indexes', async ({ page }) => {
    await gotoLarge(page, { detail: '1' });

    await row(page, 3).getByRole('button', { name: 'Expand row details' }).click();
    const detail = page.locator('.wcdv-detail-tr');
    await expect(detail).toHaveAttribute('aria-rowindex', '4');
    await expect(row(page, 5)).toContainText('100,002');
    const gap = await detail.evaluate((el) =>
      el.nextElementSibling!.getBoundingClientRect().top - el.getBoundingClientRect().bottom);
    expect(Math.abs(gap)).toBeLessThan(1);

    // One expanded detail row before it shifts row 15000 to aria-rowindex 15003.
    await page.evaluate(() => window.__wcdvGrid!.scrollToRow(15000, 'top'));
    await expect(row(page, 15003)).toBeInViewport();
    await expect(row(page, 15003)).toContainText('115,000');
  });

  test('virtualize: false keeps "Show More"', async ({ page }) => {
    await gotoLarge(page, { virtualize: 'false' });
    await expect(bodyRows(page)).toHaveCount(100);
    await expect(page.getByRole('button', { name: 'Show More' })).toBeVisible();
  });
});
