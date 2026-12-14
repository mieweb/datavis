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
});
