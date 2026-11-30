import { expect, test } from '@playwright/test';
import { loginAs, PASSWORD } from './helpers';

test('an admin invites a new person who signs up and lands in the org with the invited role', async ({
  page,
  browser,
}) => {
  const email = `newhire-${Date.now()}@acme.test`;
  await loginAs(page, 'admin@acme.test');
  await page.getByRole('link', { name: 'Members' }).click();
  await page.getByPlaceholder('colleague@company.com').fill(email);
  await page.getByLabel('Invite role').selectOption('member');
  await page.getByRole('button', { name: 'Send invite' }).click();
  const link = await page.getByTestId('invite-link').textContent();
  expect(link).toContain('/invite/');

  // The invitee: a separate browser context = a different person with no session.
  const invitee = await (await browser.newContext()).newPage();
  await invitee.goto(new URL(link!).pathname);
  await expect(invitee).toHaveURL(/\/login\?next=/);
  await invitee.getByRole('link', { name: 'Sign up' }).click();
  await invitee.getByLabel('Name').fill('New Hire');
  await invitee.getByLabel('Email').fill(email);
  await invitee.getByLabel('Password').fill(PASSWORD);
  await invitee.getByRole('button', { name: 'Create account' }).click();

  await expect(invitee).toHaveURL(/\/invite\//);
  await invitee.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(invitee).toHaveURL(/\/o\/acme\/projects/);
  await expect(invitee.getByText('Your role')).toContainText('member');

  // Back on the admin's side, the new member is listed and the action is in the audit log.
  await page.reload();
  await expect(page.getByText(email)).toBeVisible();
  await page.getByRole('link', { name: 'Audit log' }).click();
  await expect(page.getByText(/New Hire\s*joined as member/)).toBeVisible();
});
