import type { INestApplication } from '@nestjs/common';
import { addBusinessDays, dateInZone } from '@sn/shared';
import { and, eq, sql } from 'drizzle-orm';
import type request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readZip } from '../src/common/zip/zip';
import { auditLog, dataExportRequests } from '../src/database/schema';
import { PrivacyService } from '../src/modules/privacy/privacy.service';
import { browser, createTestApp, db, lastMailTo, tokenFromMail, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization, PASSWORD, postRaw } from './helpers';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

function binary(res: request.Response, cb: (err: Error | null, body: Buffer) => void) {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
}

describe('Datos del titular', () => {
  let app: INestApplication;
  let privacy: PrivacyService;
  let slug: string;
  let owner: Browser;
  let assistant: Browser;
  let portal: Browser;
  let other: Browser;
  let clientId: string;
  let orgId: string;
  let exportId: string;
  let requestId: string;

  beforeAll(async () => {
    app = await createTestApp();
    privacy = app.get(PrivacyService);
    slug = uniq('titular');
    owner = await newOrganization(app, slug);
    assistant = (await inviteAndAccept(app, owner, slug, 'assistant', `asist-${slug}@prueba.test`)).b;
    other = await newOrganization(app, uniq('titular-otra'));
    const email = `${uniq('cli')}@prueba.test`;
    const c = await owner.post('/clients', { firstName: 'Sofía', lastName: 'Datos', email });
    expect(c.status).toBe(201);
    clientId = c.body.id;
    expect((await owner.patch(`/clients/${clientId}`, { nationalId: '1-0234-0567' })).status).toBe(200);
    const m = await owner.post(`/clients/${clientId}/measurements`, { measuredAt: '2026-06-01T15:00:00Z', values: { weight: 62, height: 160 } });
    expect(m.status, JSON.stringify(m.body)).toBe(201);
    const doc = await postRaw(owner, `/clients/${clientId}/documents?category=lab_result&title=${encodeURIComponent('Hemograma de junio')}&documentDate=2026-06-02&fileName=hemograma.pdf`, PDF, 'application/pdf');
    expect(doc.status, JSON.stringify(doc.body)).toBe(201);
    expect((await owner.post(`/clients/${clientId}/portal-invitation`)).status).toBe(204);
    portal = browser(app, slug);
    const token = tokenFromMail(lastMailTo(app, email).text);
    expect((await portal.post('/auth/accept-invitation', { token, password: PASSWORD })).status).toBe(200);
    const [row] = (await db(app).asSystem((tx) => tx.execute<{ organization_id: string }>(sql`SELECT organization_id FROM clients WHERE id = ${clientId}`))).rows;
    orgId = row!.organization_id;
  });

  afterAll(async () => {
    await app?.close();
  });

  describe('exportación', () => {
    it('el cliente la pide en el portal y el trabajador la prepara', async () => {
      const first = await portal.post('/portal/privacy/exports');
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      expect(first.body.status).toBe('pending');
      exportId = first.body.id;
      // Pedirla otra vez mientras está en cola devuelve la misma.
      expect((await portal.post('/portal/privacy/exports')).body.id).toBe(exportId);

      expect(await privacy.processExports()).toBe(1);
      const list = await portal.get('/portal/privacy/exports');
      expect(list.body[0]).toMatchObject({ id: exportId, status: 'ready', requestedFrom: 'portal' });
      expect(list.body[0].expiresAt).toBeTruthy();
    });

    it('el ZIP trae los datos, la cédula legible y los documentos', async () => {
      const dl = await portal.get(`/portal/privacy/exports/${exportId}/file`).buffer(true).parse(binary);
      expect(dl.status).toBe(200);
      expect(dl.headers['content-type']).toContain('application/zip');
      const zip = readZip(dl.body as Buffer);
      expect([...zip.keys()]).toEqual(expect.arrayContaining(['LEEME.txt', 'datos.json', 'documentos/2026-06-02-Hemograma-de-junio.pdf']));
      expect(zip.get('documentos/2026-06-02-Hemograma-de-junio.pdf')!.equals(PDF)).toBe(true);
      const data = JSON.parse(zip.get('datos.json')!.toString('utf8'));
      expect(data.cliente).toMatchObject({ firstName: 'Sofía', lastName: 'Datos', nationalId: '102340567' });
      expect(data.cliente.organizationId).toBeUndefined();
      expect(data.cliente.nationalIdEnc).toBeUndefined();
      expect(data.mediciones).toHaveLength(1);
      expect(data.mediciones[0].values.find((v: { code: string }) => v.code === 'weight')).toMatchObject({ value: 62 });
      expect(data.expediente.documentos).toHaveLength(1);
      for (const key of ['planes_alimenticios', 'checklist', 'cumplimiento_diario', 'rutinas', 'entrenamientos', 'cuestionarios', 'recordatorios', 'citas']) {
        expect(Array.isArray(data[key]), key).toBe(true);
      }

      const logged = await db(app).asSystem((tx) =>
        tx.select().from(auditLog).where(and(eq(auditLog.organizationId, orgId), eq(auditLog.action, 'export'), eq(auditLog.entityId, exportId))),
      );
      expect(logged.length).toBeGreaterThanOrEqual(1);
      expect(logged[0]!.actorType).toBe('client');
    });

    it('el equipo la ve con privacy.manage; la asistente y otra organización no', async () => {
      const list = await owner.get(`/clients/${clientId}/privacy/exports`);
      expect(list.status).toBe(200);
      expect(list.body.map((e: { id: string }) => e.id)).toContain(exportId);
      expect((await owner.get(`/clients/${clientId}/privacy/exports/${exportId}/file`).buffer(true).parse(binary)).status).toBe(200);
      expect((await assistant.get(`/clients/${clientId}/privacy/exports`)).status).toBe(403);
      expect((await assistant.get('/privacy/requests')).status).toBe(403);
      expect((await other.get(`/clients/${clientId}/privacy/exports`)).status).toBe(404);
      expect((await portal.get(`/clients/${clientId}/privacy/exports`)).status).toBe(403);
    });

    it('hasta 3 por día', async () => {
      for (let i = 0; i < 2; i++) {
        expect((await owner.post(`/clients/${clientId}/privacy/exports`)).status).toBe(201);
        expect(await privacy.processExports()).toBe(1);
      }
      const fourth = await portal.post('/portal/privacy/exports');
      expect(fourth.status).toBe(409);
      expect(fourth.body.error.message).toContain('3 exportaciones');
    });

    it('vence a los 7 días y ya no se descarga', async () => {
      await db(app).asSystem((tx) =>
        tx
          .update(dataExportRequests)
          .set({ expiresAt: new Date(Date.now() - 60_000) })
          .where(and(eq(dataExportRequests.organizationId, orgId), eq(dataExportRequests.id, exportId))),
      );
      expect(await privacy.expireExports()).toBeGreaterThanOrEqual(1);
      const list = await portal.get('/portal/privacy/exports');
      expect(list.body.find((e: { id: string }) => e.id === exportId).status).toBe('expired');
      expect((await portal.get(`/portal/privacy/exports/${exportId}/file`)).status).toBe(409);
    });
  });

  describe('solicitudes', () => {
    it('el cliente pide una corrección y vence en 5 días hábiles', async () => {
      expect((await portal.post('/portal/privacy/requests', { requestType: 'rectification' })).status).toBe(400);
      const res = await portal.post('/portal/privacy/requests', { requestType: 'rectification', details: 'Mi fecha de nacimiento es otra.' });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      requestId = res.body.id;
      expect(res.body).toMatchObject({ status: 'received', channel: 'portal', overdue: false, clientName: null });
      expect(res.body.dueOn).toBe(addBusinessDays(dateInZone('America/Costa_Rica'), 5));

      const inbox = await owner.get('/notifications');
      expect(JSON.stringify(inbox.body)).toContain('hizo una solicitud sobre sus datos');
    });

    it('el equipo la ve, la atiende y el cliente ve la respuesta', async () => {
      const open = await owner.get('/privacy/requests');
      expect(open.status).toBe(200);
      expect(open.body.items[0]).toMatchObject({ id: requestId, clientName: 'Sofía Datos', requestType: 'rectification' });
      expect((await owner.get('/privacy/requests/count')).body).toEqual({ open: 1, overdue: 0 });

      expect((await owner.patch(`/privacy/requests/${requestId}`, { status: 'in_progress' })).body.status).toBe('in_progress');
      expect((await owner.patch(`/privacy/requests/${requestId}`, { status: 'resolved' })).status).toBe(400);
      const done = await owner.patch(`/privacy/requests/${requestId}`, { status: 'resolved', resolutionNotes: 'Corregimos la fecha de nacimiento.' });
      expect(done.status).toBe(200);
      expect(done.body.resolvedAt).toBeTruthy();
      expect((await owner.patch(`/privacy/requests/${requestId}`, { status: 'rejected', resolutionNotes: 'x' })).status).toBe(409);

      const mine = await portal.get('/portal/privacy/requests');
      expect(mine.body[0]).toMatchObject({ id: requestId, status: 'resolved', resolutionNotes: 'Corregimos la fecha de nacimiento.' });
      const closed = await owner.get('/privacy/requests?state=closed');
      expect(closed.body.items.map((r: { id: string }) => r.id)).toContain(requestId);
      expect((await owner.get('/privacy/requests')).body.items).toHaveLength(0);
      expect((await other.patch(`/privacy/requests/${requestId}`, { status: 'in_progress' })).status).toBe(404);
    });

    it('el equipo registra las que llegan por otro medio, hasta 5 abiertas', async () => {
      const res = await owner.post(`/clients/${clientId}/privacy/requests`, { requestType: 'deletion', details: 'La pidió por teléfono.' });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ channel: 'team', clientName: 'Sofía Datos' });
      for (let i = 0; i < 4; i++) expect((await portal.post('/portal/privacy/requests', { requestType: 'access' })).status).toBe(201);
      expect((await portal.post('/portal/privacy/requests', { requestType: 'access' })).status).toBe(409);

      // Paginación por fecha límite.
      const page1 = await owner.get('/privacy/requests?limit=3');
      expect(page1.body.items).toHaveLength(3);
      const page2 = await owner.get(`/privacy/requests?limit=3&cursor=${page1.body.nextCursor}`);
      expect(page2.body.items).toHaveLength(2);
      expect(page2.body.nextCursor).toBeNull();
    });
  });
});
