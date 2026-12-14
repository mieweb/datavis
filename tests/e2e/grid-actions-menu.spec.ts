import { expect, test } from '@playwright/test';

import { gotoHarness } from './helpers';

test.describe('Grid actions menu', () => {
  test.use({ viewport: { width: 1280, height: 1000 } });

  test('is hidden while controls are visible and returns when they close', async ({ page }) => {
    await gotoHarness(page, 'default', { mode: 'default' });

    const gridActions = page.getByRole('button', { name: 'Grid actions' });
    await expect(gridActions).toBeVisible();
    await gridActions.click();
    const menu = page.locator('[data-slot="dropdown-menu"]');
    await expect(menu).toBeVisible();

    await menu.getByRole('button', { name: 'Controls' }).click();
    await expect(menu).toHaveCount(0);
    await expect(gridActions).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: /Add aggregate/ })).toBeVisible();

    await page.getByRole('button', { name: 'Controls' }).click();
    await expect(page.getByRole('combobox', { name: /Add aggregate/ })).toHaveCount(0);
    await expect(gridActions).toBeVisible();
  });

  test('download and clipboard use the selected date format and the same rows', async ({ page, context }) => {
    await page.setViewportSize({ width: 1216, height: 354 });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await gotoHarness(page, 'default', { mode: 'default' });
    const grid = page.getByRole('grid');
    await grid.getByRole('button', { name: 'Sort by Hire Date' }).click({ button: 'right' });
    await page.getByText('Date Format', { exact: true }).hover();
    await page.getByText(/^ISO\s/).click();
    await expect(grid.getByText('2019-03-15', { exact: true })).toBeVisible();

    const actions = page.getByRole('button', { name: 'Grid actions' });
    await actions.click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download CSV' }).click();
    const stream = await (await download).createReadStream();
    const bytes: Buffer[] = [];
    for await (const chunk of stream) bytes.push(chunk as Buffer);
    const csv = Buffer.concat(bytes).toString('utf8');
    expect(csv).toContain('2019-03-15');
    await actions.click();
    await page.getByRole('button', { name: 'Copy to Clipboard' }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(csv);
  });

  test('a keyboard user can choose a date preset in a short viewport', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await gotoHarness(page, 'default', { mode: 'default' });
    const grid = page.getByRole('grid');
    const column = grid.getByRole('separator', { name: 'Resize column Hire Date' });
    await grid.focus();
    for (let index = 0; index < 20; index++) {
      await page.keyboard.press('Tab');
      if (await column.evaluate(node => node === document.activeElement)) break;
    }
    await expect(column).toBeFocused();
    await page.keyboard.press('Shift+F10');
    const trigger = page.getByRole('menuitem', { name: 'Date Format' });
    await expect(trigger).toBeVisible();
    await page.keyboard.press('End');
    await expect(trigger).toBeFocused();
    await page.keyboard.press('ArrowRight');
    const first = page.getByRole('menuitemradio').first();
    await expect(first).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(first).toBeFocused();
    await page.keyboard.press('End');
    const last = page.getByRole('menuitemradio', { name: /^Relative/ });
    await expect(last).toBeFocused();
    await expect(last).toBeInViewport();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('menuitemradio', { name: /^ISO/ })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(column).toBeFocused();
    await expect(grid.getByText('2019-03-15', { exact: true })).toBeVisible();
  });
});
