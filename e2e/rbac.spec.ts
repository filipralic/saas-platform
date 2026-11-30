import { expect, test } from '@playwright/test';
import { loginAs } from './helpers';

test.describe('role-based UI backed by API enforcement', () => {
  test('an owner can create a task and move it across the board', async ({ page }) => {
    await loginAs(page, 'owner@acme.test');
    await page.getByRole('link', { name: /Mobile app v2/ }).click();

    await page.getByLabel('Task title').fill('E2E: ship release notes');
    await page.getByLabel('Priority').selectOption('high');
    await page.getByRole('button', { name: 'Add task' }).click();

    const todo = page.getByRole('region', { name: 'To do' });
    await expect(todo.getByText('E2E: ship release notes')).toBeVisible();

    await page.getByLabel('Status of E2E: ship release notes').selectOption('done');
    await expect(page.getByRole('region', { name: 'Done' }).getByText('E2E: ship release notes')).toBeVisible();
  });

  test('a viewer sees a read-only board, and the API refuses writes even if the UI is bypassed', async ({ page }) => {
    await loginAs(page, 'viewer@acme.test');
    await expect(page.getByText("As a viewer you can't create projects.")).toBeVisible();
    await page.getByRole('link', { name: /Website redesign/ }).click();

    await expect(page.getByRole('button', { name: 'Add task' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete project' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Audit log' })).toHaveCount(0);

    const status = await page.evaluate(async () => {
      const res = await fetch('/api/orgs/acme/projects', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'sneaky' }),
      });
      return res.status;
    });
    expect(status).toBe(403);
  });

  test('a member can delete only the tasks they created', async ({ page }) => {
    await loginAs(page, 'member@acme.test');
    await page.getByRole('link', { name: /Website redesign/ }).click();
    await page.getByLabel('Task title').fill('Mine to delete');
    await page.getByRole('button', { name: 'Add task' }).click();
    await expect(page.getByRole('button', { name: 'Delete Mine to delete' })).toBeVisible();
    // "Audit current pages" was created by the admin (see seed): no delete button for the member.
    await expect(page.getByRole('button', { name: 'Delete Audit current pages' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Delete Mine to delete' }).click();
    await expect(page.getByText('Mine to delete')).toHaveCount(0);
  });
});
