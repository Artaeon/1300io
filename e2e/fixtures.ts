import { randomUUID } from 'node:crypto';
import { test as base, expect, type Page } from '@playwright/test';

// These credentials only exist in the disposable test schema.
export const admin = {
  email: 'admin@example.test', password: 'Correct-Horse-Battery-42', name: 'Demo Prüfteam',
};

export const test = base.extend<{ uniqueEmail: string }>({
  uniqueEmail: async ({}, use) => use(randomUUID() + '@example.test'),
});

test.beforeEach(async ({ request }) => {
  const status = await request.get('/api/setup/status');
  expect(status.ok()).toBe(true);
  if (!(await status.json()).initialized) {
    const setup = await request.post('/api/setup/initialize', {
      data: { admin, organization: { name: 'Demo Wohnbau' } },
    });
    expect(setup.status()).toBe(201);
  }
});

export { expect };

export async function loginUI(page: Page, email = admin.email, password = admin.password) {
  await page.goto('/login');
  await page.getByLabel('E-Mail', { exact: true }).fill(email);
  await page.getByLabel('Passwort', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Einloggen' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: /Ihre Objekte/ })).toBeVisible();
}
