import { expect, test } from '@playwright/test';

import { gotoHarness } from './helpers';

/** tableDef.rowMode reaches the table: clipped rows stay on one line. */
test.describe('Row mode', () => {
  test('cells wrap by default and clip with rowMode "clipped"', async ({ page }) => {
    const firstCell = page.locator('.wcdv-plain-table tbody tr[data-row-num] td.wcdv-td').first();

    await gotoHarness(page, 'default');
    await expect(firstCell).toHaveCSS('white-space', 'normal');

    await gotoHarness(page, 'default', { rowMode: 'clipped' });
    await expect(firstCell).toHaveCSS('white-space', 'nowrap');
    await expect(firstCell).toHaveCSS('text-overflow', 'ellipsis');
  });
});
