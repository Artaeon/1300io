import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { test, expect, loginUI } from './fixtures';

async function download(page: Page, label: string) {
  const started = page.waitForEvent('download');
  await page.getByRole('button', { name: label, exact: true }).click();
  const file = await started;
  expect(await file.failure()).toBeNull();
  return readFile(await file.path());
}

async function newProperty(page: Page) {
  const street = 'Musterhof ' + randomUUID().slice(0, 8);
  await page.getByRole('link', { name: 'Neues Objekt' }).click();
  await page.getByLabel('Adresse', { exact: true }).fill(street + ', Beispielstadt');
  await page.getByLabel('Eigentümer / Verwaltung').fill('Demo Wohnbau');
  await page.getByLabel('Anzahl der Einheiten').fill('12');

  // Use the real sample catalog and narrow the scope to two questions.
  const sections = page.locator('details');
  await expect(sections).toHaveCount(11);
  for (const section of await sections.all()) {
    await section.locator('summary').click();
    await section.getByRole('button', { name: 'Alle abwählen' }).click();
  }
  await page.getByRole('checkbox', { name: /Sind die Dacheindeckungen/ }).check();
  await page.getByRole('checkbox', { name: /Sind Geländer und Handläufe/ }).check();
  await expect(page.getByRole('heading', { name: /Prüfumfang 2 \/ 55/ })).toBeVisible();
  await page.getByRole('button', { name: 'Objekt anlegen' }).click();
  await page.getByText(street, { exact: true }).click();
  await expect(page.getByRole('heading', { name: street })).toBeVisible();
}

async function start(page: Page) {
  await page.getByRole('link', { name: 'Neue Prüfung starten' }).click();
  const question = page.getByRole('group', { name: /Sind die Dacheindeckungen/ });
  await question.getByRole('button', { name: 'OK' }).click();
  await page.getByRole('button', { name: 'Weiter', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Sind Geländer und Handläufe/ })).toBeVisible();
}

async function complete(page: Page) {
  await page.getByRole('button', { name: 'Prüfung abschließen' }).click();
  await expect(page.getByRole('heading', { name: 'Prüfung abgeschlossen' })).toBeVisible();
}

test('two issues on one handrail question survive disconnection, export and a partial repair', async ({ page }) => {
  await loginUI(page);
  await newProperty(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page);
  const review = page.getByRole('button', { name: 'Zur Übersicht' });
  const finish = page.getByRole('button', { name: 'Prüfung abschließen' });
  await review.click();
  await expect(finish).toBeDisabled();
  await page.getByRole('button', { name: /Sind Geländer und Handläufe/ }).click();
  await expect(page.getByText('Gespeichert', { exact: true })).toBeVisible();

  const draftURL = page.url();
  const photo = await page.getByRole('heading', { name: /Sind Geländer und Handläufe/ }).screenshot();
  await page.context().setOffline(true);
  await page.getByRole('button', { name: 'Mangel', exact: true }).click();
  const first = page.getByRole('group', { name: 'Mangel 1', exact: true });
  await first.getByLabel('Ort').fill('Stiege A');
  await first.getByLabel('Beschreibung').fill('Handlauf locker');
  await first.getByLabel('Zuständig').fill('Haustechnik');
  await first.getByLabel('Frist').fill('2030-01-20');
  await first.getByLabel('Foto hinzufügen').setInputFiles({
    name: 'synthetic.png', mimeType: 'image/png', buffer: photo,
  });
  await expect(first.getByRole('img')).toBeVisible();
  await page.getByRole('button', { name: 'Weiteren Mangel erfassen' }).click();
  const second = page.getByRole('group', { name: 'Mangel 2', exact: true });
  await second.getByLabel('Ort').fill('Stiege B');
  await second.getByLabel('Beschreibung').fill('Endkappe fehlt');
  await review.click();
  await expect(page.getByText('Lokal gesichert', { exact: true })).toBeVisible();
  await expect(finish).toBeDisabled();

  // Close the document before reconnecting. The next view must restore
  // both findings and the actual image bytes from IndexedDB.
  await page.goto('about:blank');
  await page.context().setOffline(false);
  await page.goto(draftURL);
  await page.getByRole('button', { name: 'Entwurf fortsetzen' }).click();
  await complete(page);
  const firstReportURL = page.url();
  const pdf = await download(page, 'Bericht als PDF');
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdf.toString('latin1')).toContain('/Subtype /Image');
  const csv = (await download(page, 'Daten als CSV')).toString();
  expect(csv).toContain('Handlauf locker,/uploads/');
  expect(csv).toContain('Neu,Stiege A,Haustechnik,2030-01-20');
  expect(csv).toContain('Neu,Stiege B');
  await page.getByRole('link', { name: 'Zurück zum Objekt' }).click();
  await expect(page.getByRole('button', { name: 'Offen 2' })).toBeVisible();

  // Saving and discarding a draft cannot close an existing defect.
  await start(page);
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  const repaired = page.locator('div').filter({ has: page.locator('> strong', { hasText: 'Stiege A' }) })
    .getByRole('checkbox', { name: 'Behebung bestätigt' });
  await repaired.check();
  await expect(page.getByText('Gespeichert', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Offen 2' })).toBeVisible();
  await page.getByRole('link', { name: 'Prüfung fortsetzen' }).click();
  await page.getByRole('button', { name: 'Entwurf verwerfen' }).click();
  await page.getByRole('button', { name: 'Verwerfen', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Offen 2' })).toBeVisible();

  // A checkbox only applies to the specific finding when the visit ends.
  await start(page);
  await page.getByRole('button', { name: 'Mangel', exact: true }).click();
  await repaired.check();
  await review.click();
  await complete(page);
  const updated = (await download(page, 'Daten als CSV')).toString();
  expect(updated).toContain('Behoben,Stiege A');
  expect(updated).toContain('Weiterhin offen,Stiege B');
  await page.getByRole('link', { name: 'Zurück zum Objekt' }).click();
  await expect(page.getByRole('button', { name: 'Offen 1' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Endkappe fehlt' })).toBeVisible();
  await page.getByRole('button', { name: 'Behoben 1' }).click();
  await expect(page.getByRole('heading', { name: 'Handlauf locker' })).toBeVisible();
  await page.goto(firstReportURL);
  expect((await download(page, 'Daten als CSV')).toString()).toBe(csv);
});
