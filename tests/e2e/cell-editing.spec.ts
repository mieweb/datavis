import { expect, test, type Page } from '@playwright/test';

import { gotoHarness } from './helpers';

/**
 * Inline cell editing (Redmine #162896): start/commit/cancel, validation,
 * async saves with rollback, keyboard flow, built-in editors, per-row
 * editability and popup editors. The `editing` harness saves after 400 ms and
 * rejects the name "FAIL".
 */

declare global {
  interface Window {
    __wcdvEdits?: Array<{ field: string; oldValue: unknown; newValue: unknown }>;
  }
}

const rows = (page: Page) => page.locator('.wcdv-plain-table tbody tr[data-row-num]');
const cell = (page: Page, row: number, field: string) => rows(page).nth(row).locator(`td[data-field="${field}"]`);
const editor = (page: Page) => page.locator('.wcdv-cell-editor');
const lastEdit = (page: Page) => page.evaluate(() => window.__wcdvEdits?.at(-1));
const liveStatus = (page: Page) => page.locator('.wcdv-plain-table > [role="status"]');

/** Focus the grid and move to a body cell with the keyboard. */
async function focusCell(page: Page, row: number, column: number) {
  await page.locator('.wcdv-plain-table table [tabindex="0"]').focus();
  await page.keyboard.press('Control+Home');
  for (let i = 0; i <= row; i++) await page.keyboard.press('ArrowDown');
  for (let i = 0; i < column; i++) await page.keyboard.press('ArrowRight');
}

test.describe('Inline cell editing', () => {
  test('double-click edits; Enter saves, shows the value while saving and returns focus', async ({ page }) => {
    await gotoHarness(page, 'editing');
    await cell(page, 1, 'name').dblclick();
    const input = page.getByRole('textbox', { name: 'Edit Name' });
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Bob Smith');

    await input.fill('Robert Smith');
    await input.press('Enter');
    await expect(cell(page, 1, 'name')).toHaveText('Robert Smith');
    await expect(cell(page, 1, 'name')).toHaveAttribute('aria-busy', 'true');
    await expect(cell(page, 1, 'name')).not.toHaveAttribute('aria-busy');
    await expect(cell(page, 1, 'name')).toBeFocused();
    expect(await lastEdit(page)).toEqual({ field: 'name', oldValue: 'Bob Smith', newValue: 'Robert Smith' });
  });

  test('validation keeps the editor open; Escape cancels and returns focus', async ({ page }) => {
    await gotoHarness(page, 'editing');
    await cell(page, 0, 'name').dblclick();
    const input = page.getByRole('textbox', { name: 'Edit Name' });
    await input.fill('');
    await input.press('Enter');
    await expect(editor(page)).toContainText('Name is required');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(liveStatus(page)).toHaveText('Name is required');

    await input.press('Escape');
    await expect(editor(page)).toHaveCount(0);
    await expect(cell(page, 0, 'name')).toHaveText('Alice Johnson');
    await expect(cell(page, 0, 'name')).toBeFocused();
    expect(await lastEdit(page)).toBeUndefined();
  });

  test('a rejected save reverts the cell and shows the error', async ({ page }) => {
    await gotoHarness(page, 'editing');
    await cell(page, 3, 'name').dblclick();
    await page.getByRole('textbox', { name: 'Edit Name' }).fill('FAIL');
    await page.keyboard.press('Enter');
    await expect(cell(page, 3, 'name')).toHaveText('FAIL');

    await expect(cell(page, 3, 'name')).toHaveText('Diana Prince');
    await expect(cell(page, 3, 'name')).toHaveAttribute('aria-invalid', 'true');
    await expect(cell(page, 3, 'name')).toHaveAttribute('title', 'Server rejected the name');
    await expect(liveStatus(page)).toHaveText("Name wasn't saved: Server rejected the name");
  });

  test('keyboard: typing starts an edit; Tab saves and edits the next editable cell', async ({ page }) => {
    await gotoHarness(page, 'editing');
    await focusCell(page, 4, 1);
    await expect(cell(page, 4, 'name')).toBeFocused();

    await page.keyboard.press('F2');
    await expect(page.getByRole('textbox', { name: 'Edit Name' })).toHaveValue('Eve Torres');
    await page.keyboard.press('Escape');
    await expect(cell(page, 4, 'name')).toBeFocused();

    await page.keyboard.type('Z');
    await expect(page.getByRole('textbox', { name: 'Edit Name' })).toHaveValue('Z');
    await page.keyboard.press('Tab');
    const select = page.getByRole('combobox', { name: 'Edit Department' });
    await expect(select).toBeFocused();
    expect(await lastEdit(page)).toEqual({ field: 'name', oldValue: 'Eve Torres', newValue: 'Z' });

    // Enter opens the options rather than saving; choosing one saves.
    await page.keyboard.press('Enter');
    await page.getByRole('option', { name: 'Finance' }).click();
    await expect(cell(page, 4, 'department')).toHaveText('Finance');
    await expect.poll(() => lastEdit(page)).toEqual({ field: 'department', oldValue: 'Marketing', newValue: 'Finance' });
  });

  test('number, checkbox and date editors save typed values', async ({ page }) => {
    await gotoHarness(page, 'editing', { editTrigger: 'click' });
    await cell(page, 1, 'salary').click();
    const salary = page.getByRole('spinbutton', { name: 'Edit Salary' });
    await salary.fill('-5');
    await salary.press('Enter');
    await expect(editor(page)).toContainText('Salary cannot be negative');
    await salary.fill('99000');
    await salary.press('Enter');
    await expect.poll(() => lastEdit(page)).toEqual({ field: 'salary', oldValue: 95000, newValue: 99000 });

    await cell(page, 1, 'active').click();
    const active = page.getByRole('checkbox', { name: 'Edit Active' });
    await expect(active).toBeFocused();
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    await expect.poll(() => lastEdit(page)).toEqual({ field: 'active', oldValue: 'true', newValue: false });

    await cell(page, 1, 'hireDate').click();
    await page.getByLabel('Edit Hire Date').fill('2024-03-15');
    await page.keyboard.press('Enter');
    await expect.poll(() => lastEdit(page)).toEqual({ field: 'hireDate', oldValue: '2020-07-01', newValue: '2024-03-15' });
  });

  test('editable can depend on the row', async ({ page }) => {
    await gotoHarness(page, 'editing', { editTrigger: 'click' });
    // Alice has no manager, so her Manager cell is read-only.
    await cell(page, 0, 'manager').click();
    await expect(editor(page)).toHaveCount(0);
    await expect(cell(page, 1, 'manager')).toHaveAttribute('aria-readonly', 'false');
  });

  test('a popup editor opens over the cell, keeps new lines and saves when focus leaves', async ({ page }) => {
    await gotoHarness(page, 'editing', { editTrigger: 'click' });
    await cell(page, 1, 'manager').click();
    const popup = page.locator('body > [data-wcdv-editor-popup]');
    const textarea = popup.getByRole('textbox', { name: 'Edit Manager' });
    await expect(textarea).toBeFocused();
    // Measured from the cell at its normal height, not one stretched by the editor.
    const cellBox = (await cell(page, 1, 'manager').boundingBox())!;
    const popupBox = (await popup.boundingBox())!;
    expect(Math.abs(popupBox.y - cellBox.y)).toBeLessThan(2);

    // The text opens selected; ArrowRight collapses it to the end (End doesn't on macOS).
    await textarea.press('ArrowRight');
    await textarea.press('Shift+Enter');
    await textarea.pressSequentially('and Bob');
    await expect(popup).toHaveCount(1);

    await page.mouse.click(5, 5);
    await expect(popup).toHaveCount(0);
    await expect.poll(() => lastEdit(page)).toEqual({ field: 'manager', oldValue: 'Alice Johnson', newValue: 'Alice Johnson\nand Bob' });
  });

  test('moving to another cell drops an invalid value and keeps the new editor open', async ({ page }) => {
    await gotoHarness(page, 'editing', { editTrigger: 'click' });
    await cell(page, 2, 'salary').click();
    await page.getByRole('spinbutton', { name: 'Edit Salary' }).fill('-1');
    await cell(page, 2, 'name').click();

    await expect(page.getByRole('textbox', { name: 'Edit Name' })).toBeFocused();
    await expect(liveStatus(page)).toHaveText('Salary not changed: Salary cannot be negative');
    await expect(cell(page, 2, 'salary')).toHaveText('140,000');
    expect(await lastEdit(page)).toBeUndefined();
  });

  test('a click that starts an edit is not a row click', async ({ page }) => {
    await gotoHarness(page, 'editing', { editTrigger: 'click' });
    await cell(page, 1, 'name').click();
    await expect(editor(page)).toHaveCount(1);
    // The harness opens its detail panel on row clicks.
    await expect(page.getByRole('dialog', { name: 'Detail panel' })).toBeHidden();
  });
});
