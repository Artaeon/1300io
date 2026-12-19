/**
 * Render the built app in a fresh browser without a live API or credentials.
 * Run npm run build with no operator overrides, then node take-screenshots.mjs.
 * All network requests are intercepted. Review images before publishing.
 */
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';

const origin = 'https://demo.invalid';
const root = resolve('client/dist');
const out = resolve('docs/screenshots');
await mkdir(out, { recursive: true });
const user = { id: 1, name: 'Demo Prüfteam', role: 'ADMIN', organizationId: 1 };
const day = '2026-03-16T08:30:00Z';
const items = [
  {
    id: 1,
    address: 'Musterhof 1, Beispielstadt',
    owner_name: 'Demo Hausverwaltung',
    units_count: 18,
    openDefectCount: 2,
    lastInspection: { ended_at: day },
  },
  {
    id: 2,
    address: 'Beispielring 7, Musterort',
    owner_name: 'Demo Wohnbau',
    units_count: 12,
    openDefectCount: 0,
    lastInspection: { ended_at: '2025-03-03T08:30:00Z' },
  },
  {
    id: 3,
    address: 'Modellplatz 5, Beispielstadt',
    owner_name: 'Demo Wohnbau',
    units_count: 28,
    openDefectCount: 0,
    lastInspection: null,
  },
];
const checklist = [
  [
    'Stiegenhaus & Allgemeinbereiche',
    'Sind Geländer und Handläufe fest verankert?',
    'Ist die Beleuchtung funktionstüchtig?',
    'Sind die Fluchtwege frei?',
  ],
  ['Fassade & Außenwände', 'Ist die Verkleidung sicher befestigt?'],
  ['Fenster, Türen & Tore', 'Sind die Eingangstüren funktionstüchtig?'],
  ['Keller', 'Sind die Abgänge sicher?'],
  ['Brandschutz', 'Sind die Fluchtpläne aktuell?'],
  ['Außenanlagen', 'Sind Gehwege frei von Schäden?'],
].map(([name, ...questions], i) => ({
  id: i + 1,
  name,
  items: questions.map((text, j) => ({ id: i * 10 + j + 1, text, category_id: i + 1 })),
}));
const findings = [
  { location: 'Stiege A, 1. OG', comment: 'Handlauf locker', assignee: 'Haustechnik', dueDate: '2026-03-24' },
  { location: 'Stiege B, EG', comment: 'Endkappe fehlt', assignee: 'Montageteam', dueDate: '2026-03-27' },
].map((row, i) => ({
  ...row,
  id: i + 1,
  checklist_item_id: 1,
  checklist_item: { category: { name: checklist[0].name } },
  status: 'OPEN',
  createdAt: day,
}));
const report = {
  id: 1,
  property_id: 1,
  property: items[0],
  inspector_name: user.name,
  ended_at: day,
  status: 'COMPLETED',
};
const routes = {
  '/api/setup/status': { initialized: true },
  '/api/version': { version: '1.0.0', sha: 'unknown' },
  '/api/users/me': user,
  '/api/properties': {
    data: items,
    total: 3,
    unfilteredTotal: 3,
    totalPages: 1,
    counts: { valid: 1, expired: 1, due: 1, defects: 1, draft: 0 },
  },
  '/api/properties/1': items[0],
  '/api/properties/1/defects': findings,
  '/api/properties/1/draft-inspection': null,
  '/api/inspections/history': { data: [report], total: 1, totalPages: 1 },
  '/api/inspections': { id: 2, property_id: 1, status: 'DRAFT', checklist },
  '/api/inspections/1': report,
  '/api/inspections/2/results': { ok: true },
  '/api/checklist/categories': checklist,
};
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined });
try {
  for (const [mode, width, height] of [
    ['desktop', 1360, 1020],
    ['mobile', 390, 844],
    ['dark', 1360, 1020],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height },
      colorScheme: mode === 'dark' ? 'dark' : 'light',
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
      locale: 'de-AT',
      timezoneId: 'Europe/Vienna',
    });
    const page = await context.newPage();
    const unexpected = [];
    page.on('pageerror', (err) => unexpected.push(err.name));
    await page.clock.setFixedTime(new Date('2026-03-18T12:00:00Z'));
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const path = url.pathname;
      if (Object.hasOwn(routes, path)) return route.fulfill({ json: routes[path] });
      if (path.startsWith('/api/')) {
        unexpected.push(path);
        return route.abort();
      }
      const file = resolve(root, '.' + (route.request().isNavigationRequest() ? '/index.html' : path));
      if (
        !file.startsWith(root + sep) ||
        !['.css', '.js', '.html', '.svg', '.webp', '.woff2', '.png'].includes(extname(file))
      )
        return route.abort();
      return route.fulfill({ path: file });
    });
    const shot = async (name, path, selector, prepare) => {
      await page.goto(origin + path);
      await page.locator(selector).first().waitFor({ timeout: 8000 });
      if (prepare) await prepare();
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map((img) => img.decode()));
      });
      if (await page.evaluate(() => document.body.scrollWidth > innerWidth))
        throw Error('Overflow ' + name + ' ' + mode);
      await page.screenshot({
        path: out + '/' + name + '-' + mode + '.png',
        fullPage: name !== 'inspection',
        animations: 'disabled',
      });
    };
    await shot('login', '/login', '#login-email');
    await page.evaluate(() => localStorage.setItem('token', 'demo-only'));
    await shot('objects', '/', '.building-name');
    await shot('findings', '/properties/1', '.finding');
    await shot('inspection', '/inspection/new/1', '.iw-item', async () => {
      await page.locator('.iw-DEFECT').first().click();
      await page.getByLabel('Behebung bestätigt').first().check();
      await page.locator('.iw-save').filter({ hasText: 'Gespeichert' }).waitFor({ timeout: 4000 });
    });
    if (unexpected.length) throw Error(unexpected.join(', '));
    await context.close();
  }
} finally {
  await browser.close();
}
