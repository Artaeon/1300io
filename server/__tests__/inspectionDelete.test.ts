import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

let app: import('express').Express;
let adminToken: string;
let propertyId: number;
let categoryId: number;
let itemId: number;

beforeAll(async () => {
  execSync('npx prisma db push --force-reset --skip-generate', {
    env: { ...process.env },
    cwd: path.resolve(__dirname, '..'),
    stdio: 'pipe',
  });

  app = (await import('../index')).default;

  const pw = await bcrypt.hash('Correct-Horse-Battery-42', 12);
  await prisma.user.create({
    data: { email: 'admin@inspdel.test', password: pw, name: 'Admin', role: 'ADMIN' },
  });

  const login = await request(app)
    .post('/api/auth/login')
    .send({ email: 'admin@inspdel.test', password: 'Correct-Horse-Battery-42' });
  adminToken = login.body.token;

  const prop = await request(app)
    .post('/api/properties')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ address: 'Insp Delete 1', owner_name: 'Test', units_count: 3 });
  propertyId = prop.body.id;

  const cat = await prisma.checklistCategory.create({
    data: {
      name: 'Dach',
      items: { create: [{ text: 'Kamin frei?' }] },
    },
    include: { items: true },
  });
  categoryId = cat.id;
  itemId = cat.items[0]!.id;
  void categoryId;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('DELETE /api/inspections/:id', () => {
  it('deletes a DRAFT inspection and its results', async () => {
    // Create draft
    const ins = await request(app)
      .post('/api/inspections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ propertyId, inspectorName: 'Tester' });
    expect(ins.status).toBe(201);

    // Only the draft answer exists until completion
    await request(app)
      .post(`/api/inspections/${ins.body.id}/results`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ checklistItemId: itemId, status: 'DEFECT', comment: 'probe' });

    // Now delete it
    const del = await request(app)
      .delete(`/api/inspections/${ins.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(del.status).toBe(200);

    // The draft and its provisional observations are gone
    const remaining = await prisma.inspection.findUnique({ where: { id: ins.body.id } });
    expect(remaining).toBeNull();
    const results = await prisma.inspectionResult.findMany({ where: { inspection_id: ins.body.id } });
    expect(results).toEqual([]);
    const openDefects = await prisma.defectTracking.findMany({
      where: { property_id: propertyId, status: 'OPEN' },
    });
    expect(openDefects).toEqual([]);
  });

  it('refuses to delete a COMPLETED inspection with 409', async () => {
    const ins = await request(app)
      .post('/api/inspections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ propertyId, inspectorName: 'Tester' });

    await request(app)
      .post(`/api/inspections/${ins.body.id}/results`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ checklistItemId: itemId, status: 'OK' });

    const complete = await request(app)
      .post(`/api/inspections/${ins.body.id}/complete`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(complete.status).toBe(200);

    const del = await request(app)
      .delete(`/api/inspections/${ins.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(del.status).toBe(409);

    // Still exists
    const still = await prisma.inspection.findUnique({ where: { id: ins.body.id } });
    expect(still).not.toBeNull();
  });

  it('returns 404 for unknown inspection id', async () => {
    const del = await request(app)
      .delete('/api/inspections/9999999')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(del.status).toBe(404);
  });

  it('requires authentication', async () => {
    const ins = await request(app)
      .post('/api/inspections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ propertyId, inspectorName: 'Tester' });

    const del = await request(app).delete(`/api/inspections/${ins.body.id}`);
    expect(del.status).toBe(401);
  });

  it('writes an audit DELETE row', async () => {
    const ins = await request(app)
      .post('/api/inspections')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ propertyId, inspectorName: 'Tester' });

    await request(app)
      .delete(`/api/inspections/${ins.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const row = await prisma.auditLog.findFirst({
      where: { action: 'DELETE', entityType: 'Inspection', entityId: ins.body.id },
    });
    expect(row).toBeTruthy();
  });
});

describe('Draft and report integrity', () => {
  const auth = () => `Bearer ${adminToken}`;
  async function createSite() {
    const site = await request(app).post('/api/properties').set('Authorization', auth())
      .send({ address: 'Beispielweg 10', owner_name: 'Prüfobjekt', units_count: 7 }).expect(201);
    return site.body.id as number;
  }
  async function start(propertyId: number) {
    const draft = await request(app).post('/api/inspections').set('Authorization', auth())
      .send({ propertyId, inspectorName: 'Prüfteam' }).expect(201);
    return draft.body.id as number;
  }
  const answer = (id: number, status: string, extra = {}) => request(app)
    .post(`/api/inspections/${id}/results`).set('Authorization', auth())
    .send({ status, checklistItemId: itemId, ...extra });
  const complete = (id: number) => request(app).post(`/api/inspections/${id}/complete`).set('Authorization', auth());
  const csv = (id: number) => request(app).get(`/api/inspections/${id}/export/csv`).set('Authorization', auth());
  const list = (propertyId: number) => prisma.defectTracking.findMany({
    where: { property_id: propertyId }, orderBy: { id: 'asc' },
  });

  it('keeps individual observations separate and reports explicit outcomes per visit', async () => {
    const site = await createSite();
    const draft = await start(site);
    const findings = [
      { location: 'Stiege 1', comment: 'Feucht', assignee: 'Technik', dueDate: '2027-01-03' },
      { location: 'Stiege 2', comment: '=SUM(3+4)' },
    ];
    await answer(draft, 'DEFECT', { findings }).expect(201);
    await csv(draft).expect(409);
    expect(await list(site)).toEqual([]);
    await complete(draft).expect(200);
    const [one, two] = await list(site);
    expect(one).toMatchObject({ ...findings[0], status: 'OPEN' });
    expect(two).toMatchObject({ ...findings[1], status: 'OPEN' });
    const first = (await csv(draft).expect(200)).text;
    expect(first).toContain('Stiege 1,Technik,2027-01-03');
    expect(first).toContain("'=SUM(3+4)");

    const discarded = await start(site);
    await answer(discarded, 'OK', { resolvedDefectIds: [one!.id, two!.id] }).expect(201);
    await request(app).delete(`/api/inspections/${discarded}`).set('Authorization', auth()).expect(200);
    expect(await list(site)).toEqual([one, two]);

    const other = await start(await createSite());
    await answer(other, 'OK', { resolvedDefectIds: [one!.id] }).expect(409);
    const revisit = await start(site);
    await answer(revisit, 'DEFECT', { findings: [], resolvedDefectIds: [one!.id] }).expect(201);
    await complete(revisit).expect(200);
    const second = (await csv(revisit).expect(200)).text;
    expect(second).toContain('Behoben,Stiege 1');
    expect(second).toContain('Weiterhin offen,Stiege 2');
    expect((await list(site)).map(d => d.status)).toEqual(['RESOLVED', 'OPEN']);

    const implicit = await start(site);
    await answer(implicit, 'OK').expect(201);
    await complete(implicit).expect(200);
    expect((await list(site)).map(d => d.status)).toEqual(['RESOLVED', 'OPEN']);
    const last = await start(site);
    await answer(last, 'OK', { resolvedDefectIds: [two!.id] }).expect(201);
    await complete(last).expect(200);
    expect((await list(site)).map(d => d.status)).toEqual(['RESOLVED', 'RESOLVED']);
    expect((await csv(draft)).text).toBe(first);
    expect((await csv(revisit)).text).toBe(second);
    await request(app).delete(`/api/properties/${site}`).set('Authorization', auth()).expect(409);
    const history = await request(app).get(`/api/inspections/history?propertyId=${site}`)
      .set('Authorization', auth()).expect(200);
    expect(history.body.total).toBe(4);
  });

  it('requires evidence before committing an auto-saved empty finding', async () => {
    const draft = await start(await createSite());
    await answer(draft, 'DEFECT', { findings: [{ comment: ' ' }] }).expect(201);
    const status = await request(app).get(`/api/inspections/${draft}/validate`)
      .set('Authorization', auth()).expect(200);
    expect(status.body.isComplete).toBe(false);
    await complete(draft).expect(409);
    await answer(draft, 'DEFECT', { findings: [{ location: 'Hof' }] }).expect(200);
    await complete(draft).expect(200);
  });

  it('serializes competing saves and completions, leaving one result and one tracked issue', async () => {
    const site = await createSite();
    const draft = await start(site);
    const saves = await Promise.all(['A', 'B'].map(comment => answer(draft, 'DEFECT', { comment })));
    expect(saves.map(r => r.status).sort()).toEqual([200, 201]);
    const completions = await Promise.all([complete(draft), complete(draft)]);
    expect(completions.map(r => r.status).sort()).toEqual([200, 400]);
    expect(await list(site)).toHaveLength(1);
    expect(await prisma.inspectionResult.count({ where: { inspection_id: draft } })).toBe(1);
  });

  it('rolls back stale simultaneous resolutions and does not create partial findings', async () => {
    const site = await createSite();
    const draft = await start(site);
    await answer(draft, 'DEFECT', { comment: 'Erstbefund' }).expect(201);
    await complete(draft).expect(200);
    const [one] = await list(site);
    const revisits = [await start(site), await start(site)];
    for (const id of revisits) {
      await answer(id, 'DEFECT', { findings: [{ comment: 'Neu' }], resolvedDefectIds: [one!.id] }).expect(201);
    }
    const responses = await Promise.all(revisits.map(complete));
    expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
    expect((await list(site)).map(d => d.status)).toEqual(['RESOLVED', 'OPEN']);
    expect(await prisma.inspection.count({ where: { property_id: site, status: 'DRAFT' } })).toBe(1);
  });

  it('keeps the object-specific checklist and the report independent of master data edits', async () => {
    const site = await createSite();
    const extra = await prisma.checklistItem.create({ data: { text: 'Zusatzfrage', category_id: categoryId } });
    await request(app).put(`/api/properties/${site}`).set('Authorization', auth())
      .send({ excludedItemIds: [extra.id, itemId] }).expect(400);
    await request(app).put(`/api/properties/${site}`).set('Authorization', auth())
      .send({ excludedItemIds: [extra.id] }).expect(200);
    const draft = await start(site);
    await answer(draft, 'OK', { checklistItemId: extra.id }).expect(400);
    await prisma.checklistItem.update({ where: { id: itemId }, data: { text: 'Neue Frage' } });
    await prisma.property.update({ where: { id: site }, data: { excludedItemIds: [] } });
    await answer(draft, 'OK').expect(201);
    await complete(draft).expect(200);
    const original = (await csv(draft).expect(200)).text;
    expect(original).toContain('Kamin frei?');
    expect(original).not.toContain('Zusatzfrage');
    await prisma.property.update({ where: { id: site }, data: { address: 'Neue Adresse' } });
    await prisma.checklistCategory.update({ where: { id: categoryId }, data: { name: 'Anders' } });
    expect((await csv(draft)).text).toBe(original);
    const next = await start(site);
    await request(app).delete(`/api/checklist/items/${extra.id}`).set('Authorization', auth()).expect(409);
    await request(app).delete(`/api/checklist/categories/${categoryId}`).set('Authorization', auth()).expect(409);
    await answer(next, 'OK').expect(201);
    await complete(next).expect(409);
  });
});
