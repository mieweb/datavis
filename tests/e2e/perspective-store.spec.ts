import { expect, test, type Page } from '@playwright/test';

import { getState, gotoHarness, runAction, runActionWithArg } from './helpers';

/**
 * Perspective store (registerPerspectiveStore) against the harness's in-memory
 * "server" (`?prefs=store`): shipped defaults, shared perspectives, private
 * copy-on-write overrides, sharing and the PHI `persistFilters` option.
 */

type ServerRecord = {
  id: string;
  name: string;
  visibility: string;
  overridesId?: string;
  isSystem?: boolean;
  config: Record<string, unknown>;
};

declare global {
  interface Window {
    __perspectiveServer?: { records: () => ServerRecord[]; reset: () => void };
  }
}

async function openAs(page: Page, role: 'user' | 'admin', params: Record<string, string> = {}) {
  await gotoHarness(page, 'default', { prefs: 'store', role, ...params });
  await expect.poll(async () => (await getState(page)).prefsReady).toBe(true);
}

const serverRecords = (page: Page) => page.evaluate(() => window.__perspectiveServer!.records());
const overrides = async (page: Page) => (await serverRecords(page)).filter((r) => r.overridesId);
const perspectiveSelect = (page: Page) => page.getByRole('combobox', { name: 'Perspective' });

async function sortBy(page: Page, field: string, dir: 'ASC' | 'DESC') {
  await runActionWithArg(page, { field, dir }, ({ field: f, dir: d }) => window.__wcdv!.actions.setSort(f, d as 'ASC' | 'DESC'));
}

async function choosePerspective(page: Page, name: string | RegExp) {
  await perspectiveSelect(page).click();
  await page.getByRole('option', { name }).click();
}

test.describe('Perspective store', () => {
  test('a user customises a shipped default privately and can reset it', async ({ page }) => {
    await openAs(page, 'user');
    await expect(perspectiveSelect(page)).toContainText('All employees (Default)');
    await expect(page.getByRole('button', { name: 'Rename' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0);

    await sortBy(page, 'name', 'DESC');
    await expect.poll(async () => (await overrides(page)).map((r) => [r.overridesId, r.visibility])).toEqual([['all', 'private']]);
    await expect(perspectiveSelect(page)).toContainText('All employees (Default, Customized)');

    // The customisation is the user's on the next visit.
    await page.reload();
    await expect.poll(async () => (await getState(page)).sort).toEqual({ vertical: [{ field: 'name', dir: 'DESC' }] });

    page.on('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Reset to default' }).click();
    await expect.poll(() => overrides(page)).toEqual([]);
    await expect.poll(async () => (await getState(page)).sort).toBeNull();
    await expect(page.getByRole('button', { name: 'Reset to default' })).toHaveCount(0);
  });

  test('team perspectives are read-only for members, and users share their own with their team', async ({ page }) => {
    await openAs(page, 'user');
    await choosePerspective(page, 'Finance team (My team)');
    await expect(page.getByRole('button', { name: 'Rename' })).toHaveCount(0);
    await sortBy(page, 'salary', 'ASC');
    await expect.poll(async () => (await overrides(page)).map((r) => r.overridesId)).toEqual(['team-finance']);

    page.on('dialog', (dialog) => dialog.accept('My view'));
    await choosePerspective(page, /New Perspective/);
    await expect(perspectiveSelect(page)).toContainText('My view');
    await expect(page.getByRole('button', { name: 'Rename' })).toBeVisible();

    const sharing = page.getByRole('combobox', { name: 'Sharing' });
    await sharing.click();
    await expect(page.getByRole('option')).toHaveText(['Only me', 'My team']);
    await page.getByRole('option', { name: 'My team' }).click();
    await expect.poll(async () => (await serverRecords(page)).find((r) => r.name === 'My view')?.visibility).toBe('team');
    await expect(perspectiveSelect(page)).toContainText('My view (My team)');
  });

  test('an admin edits a shipped default in place and users get the customised default', async ({ page }) => {
    await openAs(page, 'admin');
    await sortBy(page, 'hireDate', 'DESC');
    await expect.poll(async () => (await serverRecords(page)).find((r) => r.id === 'all')).toMatchObject({
      isSystem: true,
      visibility: 'everyone',
    });
    expect(await overrides(page)).toEqual([]);

    await openAs(page, 'user');
    await expect.poll(async () => (await getState(page)).sort).toEqual({ vertical: [{ field: 'hireDate', dir: 'DESC' }] });
    await expect(perspectiveSelect(page)).toContainText('All employees (Default)');
  });

  test('persistFilters=false keeps filter values out of the store', async ({ page }) => {
    await openAs(page, 'user', { persistFilters: 'false' });
    await runAction(page, () => window.__wcdv!.actions.setFilter({ department: { $eq: 'Engineering' } }));
    await sortBy(page, 'name', 'ASC');
    await expect.poll(async () => (await overrides(page)).length).toBe(1);
    const [saved] = await overrides(page);
    expect(saved.config.view).toMatchObject({ sort: { vertical: [{ field: 'name', dir: 'ASC' }] } });
    expect(saved.config.view).not.toHaveProperty('filter');
    // The filter still applies for this session.
    expect((await getState(page)).rowCount).toBe(3);
  });
});
