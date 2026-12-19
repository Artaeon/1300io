import { test, expect, admin, loginUI } from './fixtures';

test('a new inspector can log in and sign out without management rights', async ({ request, page, uniqueEmail }) => {
  const registration = await request.post('/api/auth/register', {
    data: { email: uniqueEmail, password: admin.password, name: 'Demo Inspektion' },
  });
  expect(registration.status()).toBe(201);
  await loginUI(page, uniqueEmail);
  await expect(page.getByRole('link', { name: 'Neues Objekt' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Abmelden' }).click();
  await expect(page).toHaveURL('/login');
});

test('wrong password leaves the visitor on the login screen', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('E-Mail', { exact: true }).fill(admin.email);
  await page.getByLabel('Passwort', { exact: true }).fill('wrong-password-12');
  await page.getByRole('button', { name: 'Einloggen' }).click();
  await expect(page.getByRole('alert')).toContainText('Ungültige Zugangsdaten');
  await expect(page).toHaveURL('/login');
});

test('password reset gives the same confirmation for unknown and existing addresses', async ({ page, uniqueEmail }) => {
  for (const email of [uniqueEmail, admin.email]) {
    await page.goto('/login');
    await page.getByRole('link', { name: 'Passwort vergessen?' }).click();
    await page.getByRole('textbox', { name: /E-?mail/i }).fill(email);
    const response = page.waitForResponse('**/api/auth/request-password-reset');
    await page.getByRole('button', { name: 'Reset-Link senden' }).click();
    expect((await response).ok()).toBe(true);
    await expect(page.getByRole('heading', { name: 'Überprüfen Sie Ihr Postfach' })).toBeVisible();
  }
});

test('a missing verification token offers a fresh link', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('link', { name: 'E-Mail bestätigen' })).toHaveAttribute('href', '/request-verification');
  await page.goto('/verify-email');
  await expect(page.getByRole('heading', { name: 'Bestätigung fehlgeschlagen' })).toBeVisible();
  await page.getByRole('link', { name: 'Neuen Link anfordern' }).click();
  await expect(page).toHaveURL('/request-verification');
});
