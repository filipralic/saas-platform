import { expect, test } from '@playwright/test';
import { loginAs } from './helpers';

test.describe('multi-tenancy', () => {
  test('a user in two organizations switches tenants and gets a different role in each', async ({ page }) => {
    await loginAs(page, 'sam@consultant.test');
    await expect(page).toHaveURL(/\/o\/acme\/projects/);
    await expect(page.getByText('Website redesign')).toBeVisible();
    await expect(page.getByRole('button', { name: 'New project' })).toBeVisible(); // member in Acme

    await page.getByLabel('Switch organization').selectOption('globex');
    await expect(page).toHaveURL(/\/o\/globex\/projects/);
    await expect(page.getByText('Q3 planning')).toBeVisible();
    await expect(page.getByText('Website redesign')).toHaveCount(0); // Acme data never shows up
    await expect(page.getByText("As a viewer you can't create projects.")).toBeVisible(); // viewer in Globex
  });

  test("another tenant's URL is indistinguishable from one that doesn't exist", async ({ page }) => {
    await loginAs(page, 'owner@globex.test');
    await page.goto('/o/acme/projects');
    await expect(page.getByText("Organization not found, or you're not a member of it.")).toBeVisible();
  });

  test('plan limits: a free tenant hits its project limit and the owner upgrades', async ({ page }) => {
    await loginAs(page, 'owner@globex.test'); // Globex is on the free plan (3 projects), has 1
    for (const name of ['Second', 'Third', 'Fourth']) {
      await page.getByRole('button', { name: 'New project' }).click();
      await page.getByLabel('Name').fill(name);
      await page.getByRole('button', { name: 'Create' }).click();
    }
    await expect(page.getByText(/The Free plan allows 3 projects/)).toBeVisible();

    await page.getByRole('link', { name: 'Upgrade in settings' }).click();
    await page.getByRole('button', { name: 'Switch to Pro' }).click();
    await expect(page.getByText('Current plan').locator('..')).toContainText('Pro');

    await page.getByRole('link', { name: 'Projects' }).click();
    await page.getByRole('button', { name: 'New project' }).click();
    await page.getByLabel('Name').fill('Fourth');
    await page.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByRole('link', { name: /Fourth/ })).toBeVisible();
  });
});
