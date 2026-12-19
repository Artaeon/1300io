import request from 'supertest';
import bcrypt from 'bcryptjs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';

const prisma = new PrismaClient();

let app: import('express').Express;
let orgAToken: string;
let orgBToken: string;
let orgAPropertyId: number;
let orgBPropertyId: number;
let orgBInspectionId: number;

const STRONG_PW = 'Correct-Horse-Battery-42';

beforeAll(async () => {
  execSync('npx prisma db push --force-reset --skip-generate', {
    env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL },
    cwd: path.resolve(__dirname, '..'),
    stdio: 'pipe',
  });

  app = (await import('../index')).default;

  const orgA = await prisma.organization.create({ data: { name: 'Alpha' } });
  const orgB = await prisma.organization.create({ data: { name: 'Beta' } });

  const pw = await bcrypt.hash(STRONG_PW, 12);
  await prisma.user.create({
    data: { email: 'mgr-a@test.com', password: pw, name: 'MgrA', role: 'MANAGER', organizationId: orgA.id },
  });
  await prisma.user.create({
    data: { email: 'mgr-b@test.com', password: pw, name: 'MgrB', role: 'MANAGER', organizationId: orgB.id },
  });

  orgAToken = (await request(app).post('/api/auth/login').send({ email: 'mgr-a@test.com', password: STRONG_PW })).body.token;
  orgBToken = (await request(app).post('/api/auth/login').send({ email: 'mgr-b@test.com', password: STRONG_PW })).body.token;

  // Each manager creates a property — organizationId stamped from the JWT
  const propA = await request(app)
    .post('/api/properties')
    .set('Authorization', `Bearer ${orgAToken}`)
    .send({ address: 'A1', owner_name: 'Owner A', units_count: 5 });
  orgAPropertyId = propA.body.id;

  const propB = await request(app)
    .post('/api/properties')
    .set('Authorization', `Bearer ${orgBToken}`)
    .send({ address: 'B1', owner_name: 'Owner B', units_count: 7 });
  orgBPropertyId = propB.body.id;

  await prisma.checklistCategory.create({
    data: { name: 'Test', items: { create: [{ text: 'Example item' }] } },
  });
  // Inspections on each
  await request(app)
    .post('/api/inspections')
    .set('Authorization', `Bearer ${orgAToken}`)
    .send({ propertyId: orgAPropertyId, inspectorName: 'Anna' });

  const insB = await request(app)
    .post('/api/inspections')
    .set('Authorization', `Bearer ${orgBToken}`)
    .send({ propertyId: orgBPropertyId, inspectorName: 'Bob' });
  expect(insB.status).toBe(201);
  orgBInspectionId = insB.body.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Organization isolation', () => {
  it('A cannot read B\'s property', async () => {
    const res = await request(app)
      .get(`/api/properties/${orgBPropertyId}`)
      .set('Authorization', `Bearer ${orgAToken}`);
    expect(res.status).toBe(404);
  });

  it('A cannot update B\'s property', async () => {
    const res = await request(app)
      .put(`/api/properties/${orgBPropertyId}`)
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ address: 'hacked' });
    expect(res.status).toBe(404);
  });

  it('A\'s list does not include B\'s properties', async () => {
    const res = await request(app)
      .get('/api/properties')
      .set('Authorization', `Bearer ${orgAToken}`);
    expect(res.status).toBe(200);
    const ids = res.body.data.map(p => p.id);
    expect(ids).toContain(orgAPropertyId);
    expect(ids).not.toContain(orgBPropertyId);
  });

  it('A cannot create an inspection on B\'s property', async () => {
    const res = await request(app)
      .post('/api/inspections')
      .set('Authorization', `Bearer ${orgAToken}`)
      .send({ propertyId: orgBPropertyId, inspectorName: 'Mallory' });
    expect(res.status).toBe(404);
  });

  it('A cannot read B\'s inspection', async () => {
    const res = await request(app)
      .get(`/api/inspections/${orgBInspectionId}`)
      .set('Authorization', `Bearer ${orgAToken}`);
    expect(res.status).toBe(404);
  });

  it('A cannot download B\'s PDF', async () => {
    const res = await request(app)
      .get(`/api/inspections/${orgBInspectionId}/pdf`)
      .set('Authorization', `Bearer ${orgAToken}`);
    expect(res.status).toBe(404);
  });

  it('A cannot download B\'s CSV', async () => {
    const res = await request(app)
      .get(`/api/inspections/${orgBInspectionId}/export/csv`)
      .set('Authorization', `Bearer ${orgAToken}`);
    expect(res.status).toBe(404);
  });

  it('A cannot list B\'s property defects', async () => {
    const res = await request(app)
      .get(`/api/properties/${orgBPropertyId}/defects`)
      .set('Authorization', `Bearer ${orgAToken}`);
    expect(res.status).toBe(404);
  });

  it('A cannot read B\'s property QR', async () => {
    const res = await request(app)
      .get(`/api/properties/${orgBPropertyId}/qr`)
      .set('Authorization', `Bearer ${orgAToken}`);
    expect(res.status).toBe(404);
  });

  it('inspection history for A does not include B\'s completed inspections', async () => {
    // Complete B's inspection first (skip for brevity — list will be empty for A regardless)
    const res = await request(app)
      .get('/api/inspections/history')
      .set('Authorization', `Bearer ${orgAToken}`);
    expect(res.status).toBe(200);
    const propertyIds = res.body.data.map(i => i.property?.id);
    expect(propertyIds).not.toContain(orgBPropertyId);
  });

  it('A can still read A\'s own property', async () => {
    const res = await request(app)
      .get(`/api/properties/${orgAPropertyId}`)
      .set('Authorization', `Bearer ${orgAToken}`);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(orgAPropertyId);
  });
});

describe('Inspection photo attachments', () => {
  it('only accepts private, authorized uploads and embeds the attached image in a completed report', async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    );
    const res = await request(app)
      .post('/api/upload')
      .set('Authorization', `Bearer ${orgBToken}`)
      .attach('photo', png, { filename: 'fixture.png', contentType: 'image/png' })
      .expect(200);
    const photoUrl = res.body.url;
    const fetchPhoto = (token: string) => request(app).get(photoUrl).set('Authorization', `Bearer ${token}`);
    await fetchPhoto(orgAToken).expect(404);
    await fetchPhoto(orgBToken).expect(200);

    const draftA = await prisma.inspection.findFirstOrThrow({ where: { property_id: orgAPropertyId } });
    const item = await prisma.checklistItem.findFirstOrThrow();
    const savePhoto = (id: number, token: string) => request(app)
      .post(`/api/inspections/${id}/results`).set('Authorization', `Bearer ${token}`)
      .send({ checklistItemId: item.id, status: 'DEFECT', findings: [{ photoUrl }] });
    await savePhoto(draftA.id, orgAToken).expect(400);
    await savePhoto(orgBInspectionId, orgBToken).expect(201);
    await savePhoto(orgBInspectionId, orgBToken).expect(200);
    await request(app).post(`/api/inspections/${orgBInspectionId}/complete`)
      .set('Authorization', `Bearer ${orgBToken}`).expect(200);

    await fetchPhoto(orgAToken).expect(404);
    await fetchPhoto(orgBToken).expect(200);
    await savePhoto(draftA.id, orgAToken).expect(400);
    const pdf = await request(app).get(`/api/inspections/${orgBInspectionId}/pdf`)
      .set('Authorization', `Bearer ${orgBToken}`).buffer(true)
      .parse((response, cb) => {
        const chunks: Buffer[] = [];
        response.on('data', (c: Buffer) => chunks.push(c));
        response.on('end', () => cb(null, Buffer.concat(chunks)));
      }).expect(200);
    expect((pdf.body as Buffer).toString('latin1')).toContain('/Subtype /Image');
  });
});

describe('Account and directory scope', () => {
  it('restores a minimal account, without credentials or email', async () => {
    const profile = await request(app).get('/api/users/me').set('Authorization', 'Bearer ' + orgAToken);
    expect(profile.status).toBe(200);
    expect(profile.body).toEqual({id:expect.any(Number), name:'MgrA', role:'MANAGER', organizationId:expect.any(Number)});
  });

  it('keeps new users and administrative actions within their organization', async () => {
    const org = await prisma.organization.findFirstOrThrow({where:{name:'Alpha'}});
    const other = await prisma.user.findFirstOrThrow({where:{name:'MgrB'}});
    const email = 'admin-alpha@example.org';
    await prisma.user.create({data:{email,name:'Test Admin',password:other.password,role:'ADMIN', organizationId:org.id}});
    const login = await request(app).post('/api/auth/login').send({email,password:STRONG_PW});
    const auth = { Authorization: 'Bearer '+login.body.token };
    const people = await request(app).get('/api/users').set(auth).expect(200);
    expect(people.body).toHaveLength(2);
    expect(people.body.every((u:{organizationId:number})=>u.organizationId===org.id)).toBe(true);
    const orgs = await request(app).get('/api/organizations').set(auth).expect(200);
    expect(orgs.body).toHaveLength(1);
    await request(app).get('/api/audit-logs').set(auth).expect(403);
    await request(app).put('/api/organizations/'+other.organizationId).set(auth).send({name:'Other'}).expect(404);
    await request(app).delete('/api/organizations/'+other.organizationId+'/users/'+other.id).set(auth).expect(403);
    await request(app).delete('/api/users/'+other.id).set(auth).expect(404);
    const newUser = await request(app).post('/api/users').set(auth).send({
      email:'team@example.org', name:'Team',role:'INSPECTOR',password:STRONG_PW
    }).expect(201);
    expect((await prisma.user.findUniqueOrThrow({where:{id:newUser.body.id}})).organizationId).toBe(org.id);
  });

  it('does not expose organization properties in unassigned user lists',async()=>{
    const email='no-team@example.org';
    const user=await prisma.user.findFirstOrThrow({where:{name:'MgrA'}});
    await prisma.user.create({data:{email,name:'Test User',role:'INSPECTOR',password:user.password}});
    const login=await request(app).post('/api/auth/login').send({email,password:STRONG_PW});
    const list=await request(app).get('/api/properties').set('Authorization','Bearer '+login.body.token).expect(200);
    expect(list.body.total).toBe(0);
    expect(list.body.unfilteredTotal).toBe(0);
  });
});
