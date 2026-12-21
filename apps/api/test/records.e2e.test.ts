import type { INestApplication } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, clients } from '../src/database/schema';
import { createTestApp, db, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization, postRaw } from './helpers';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

/** Lee el cuerpo de una descarga como bytes. */
function binary(res: request.Response, cb: (err: Error | null, body: Buffer) => void) {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
}

describe('Expediente clínico', () => {
  let app: INestApplication;
  let slug: string;
  let owner: Browser;
  let nutri: Browser;
  let nutriMembershipId: string;
  let assistant: Browser;
  let clientId: string; // cliente de la nutricionista
  let ownerClientId: string; // cliente de la dueña (la nutricionista no lo atiende)

  beforeAll(async () => {
    app = await createTestApp();
    slug = uniq('exp');
    owner = await newOrganization(app, slug);
    const n = await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`);
    nutri = n.b;
    nutriMembershipId = n.membershipId;
    assistant = (await inviteAndAccept(app, owner, slug, 'assistant', `asist-${slug}@prueba.test`)).b;

    const c = await nutri.post('/clients', { firstName: 'María', lastName: 'Solís', sex: 'female', birthDate: '1990-04-12' });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    clientId = c.body.id;
    const oc = await owner.post('/clients', { firstName: 'Pedro', lastName: 'Rojas', primaryMembershipId: null });
    ownerClientId = oc.body.id;
  });
  afterAll(async () => {
    await app?.close();
  });

  describe('Cédula cifrada', () => {
    it('la guarda cifrada, la devuelve normalizada y no deja repetirla', async () => {
      const res = await owner.patch(`/clients/${ownerClientId}`, { nationalId: '1-0234-0567' });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.nationalId).toBe('102340567');

      const stored = await db(app).asSystem(async (tx) => {
        const [row] = await tx
          .select({ enc: clients.nationalIdEnc, hash: clients.nationalIdHash })
          .from(clients)
          .where(eq(clients.id, ownerClientId));
        return row!;
      });
      expect(stored.enc).toBeInstanceOf(Buffer);
      expect(stored.enc!.toString('latin1')).not.toContain('102340567');
      expect(stored.hash!.length).toBe(32);

      const dup = await owner.post('/clients', { firstName: 'Otro', lastName: 'Cliente', nationalId: '102340567' });
      expect(dup.status).toBe(409);
      expect(dup.body.error.fields).toHaveProperty('nationalId');

      // La bitácora del cambio no trae la cédula.
      const changes = await db(app).asSystem((tx) =>
        tx
          .select({ changes: auditLog.changes })
          .from(auditLog)
          .where(and(eq(auditLog.entityId, ownerClientId), eq(auditLog.action, 'update'))),
      );
      expect(JSON.stringify(changes)).not.toContain('102340567');

      const bad = await owner.patch(`/clients/${ownerClientId}`, { nationalId: '12' });
      expect(bad.status).toBe(400);
      const clear = await owner.patch(`/clients/${ownerClientId}`, { nationalId: '' });
      expect(clear.body.nationalId).toBeNull();
    });
  });

  describe('Objetivos y hábitos', () => {
    it('empieza vacío y guarda cambios parciales con campos propios', async () => {
      const empty = await nutri.get(`/clients/${clientId}/intake`);
      expect(empty.status).toBe(200);
      expect(empty.body).toMatchObject({ goals: [], activityLevel: null, updatedAt: null });

      const field = await owner.post('/custom-fields', { entity: 'client_intake', key: 'deporte', label: 'Deporte que practica', fieldType: 'text' });
      expect(field.status, JSON.stringify(field.body)).toBe(201);

      const saved = await nutri.put(`/clients/${clientId}/intake`, {
        goals: ['fat_loss', 'health'],
        activityLevel: 'light',
        sleepHours: '7,5',
        stressLevel: 6,
        customFields: { deporte: 'Natación' },
      });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      expect(saved.body).toMatchObject({ goals: ['fat_loss', 'health'], activityLevel: 'light', sleepHours: 7.5, stressLevel: 6, customFields: { deporte: 'Natación' } });

      const partial = await nutri.put(`/clients/${clientId}/intake`, { observations: 'Prefiere comidas sencillas.' });
      expect(partial.body).toMatchObject({ goals: ['fat_loss', 'health'], sleepHours: 7.5, observations: 'Prefiere comidas sencillas.', customFields: { deporte: 'Natación' } });

      const invalid = await nutri.put(`/clients/${clientId}/intake`, { stressLevel: 14, goals: ['volar'] });
      expect(invalid.status).toBe(400);
    });
  });

  describe('Condiciones y medicamentos', () => {
    it('registra una alergia, la desactiva y la deja en el historial', async () => {
      const created = await nutri.post(`/clients/${clientId}/conditions`, { kind: 'food_allergy', name: 'Maní', code: 'peanut', severity: 'life_threatening' });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      await nutri.post(`/clients/${clientId}/conditions`, { kind: 'family_history', name: 'Diabetes tipo 2', relationship: 'madre' });

      const off = await nutri.patch(`/clients/${clientId}/conditions/${created.body.id}`, { isActive: false, resolvedAt: '2024-01-10' });
      expect(off.body).toMatchObject({ isActive: false, resolvedAt: '2024-01-10' });

      const list = await nutri.get(`/clients/${clientId}/conditions`);
      expect(list.body.map((c: { name: string }) => c.name)).toEqual(['Diabetes tipo 2', 'Maní']);

      // Otro id cambiando el último carácter (si ya era 0, reemplazarlo por 0 daría el mismo id).
      const otherId = created.body.id.replace(/.$/, (c: string) => (c === '0' ? '1' : '0'));
      const missing = await nutri.patch(`/clients/${clientId}/conditions/${otherId}`, { isActive: true });
      expect(missing.status).toBe(404);
    });

    it('registra medicamentos y suplementos', async () => {
      const med = await nutri.post(`/clients/${clientId}/medications`, { kind: 'medication', name: 'Metformina', dose: '850 mg', frequency: 'Cada 12 horas' });
      expect(med.status).toBe(201);
      const sup = await nutri.post(`/clients/${clientId}/medications`, { kind: 'supplement', name: 'Vitamina D', dose: '1000 UI' });
      const upd = await nutri.patch(`/clients/${clientId}/medications/${sup.body.id}`, { isActive: false, endedOn: '2025-01-01' });
      expect(upd.body.isActive).toBe(false);
      const list = await nutri.get(`/clients/${clientId}/medications`);
      expect(list.body.map((m: { name: string }) => m.name)).toEqual(['Metformina', 'Vitamina D']);
    });
  });

  describe('Consultas', () => {
    it('lista de la más reciente a la más vieja por páginas y no deja editar una cerrada', async () => {
      const dates = ['2025-01-10T15:00:00Z', '2025-02-10T15:00:00Z', '2025-03-10T15:00:00Z'];
      const ids: string[] = [];
      for (const occurredAt of dates) {
        const res = await nutri.post(`/clients/${clientId}/consultations`, { consultationType: 'follow_up', occurredAt, reason: 'Control mensual' });
        expect(res.status, JSON.stringify(res.body)).toBe(201);
        expect(res.body.membershipId).toBe(nutriMembershipId);
        expect(res.body.professionalName).toBe('Laura Mora');
        ids.push(res.body.id);
      }
      const page1 = await nutri.get(`/clients/${clientId}/consultations?limit=2`);
      expect(page1.body.items.map((c: { id: string }) => c.id)).toEqual([ids[2], ids[1]]);
      expect(page1.body.nextCursor).toBeTruthy();
      const page2 = await nutri.get(`/clients/${clientId}/consultations?limit=2&cursor=${page1.body.nextCursor}`);
      expect(page2.body.items.map((c: { id: string }) => c.id)).toEqual([ids[0]]);
      expect(page2.body.nextCursor).toBeNull();

      const edited = await nutri.patch(`/clients/${clientId}/consultations/${ids[2]}`, { notes: 'Bajó 1 kg.', assessment: 'Buena adherencia.' });
      expect(edited.body).toMatchObject({ notes: 'Bajó 1 kg.', assessment: 'Buena adherencia.' });
      const closed = await nutri.post(`/clients/${clientId}/consultations/${ids[2]}/close`);
      expect(closed.body.closedAt).toBeTruthy();
      const locked = await nutri.patch(`/clients/${clientId}/consultations/${ids[2]}`, { notes: 'Otro cambio' });
      expect(locked.status).toBe(409);

      const future = await nutri.post(`/clients/${clientId}/consultations`, { occurredAt: '2099-01-01T00:00:00Z' });
      expect(future.status).toBe(400);
    });
  });

  describe('Documentos', () => {
    it('sube un PDF, lo descarga igual, registra la lectura y lo retira', async () => {
      const up = await postRaw(nutri, `/clients/${clientId}/documents?category=lab_result&title=${encodeURIComponent('Hemograma')}&documentDate=2025-03-01&fileName=hemograma.pdf`, PDF, 'application/pdf');
      expect(up.status, JSON.stringify(up.body)).toBe(201);
      expect(up.body).toMatchObject({ category: 'lab_result', title: 'Hemograma', mimeType: 'application/pdf', sizeBytes: PDF.length, fileName: 'hemograma.pdf', uploadedByName: 'Laura Mora' });

      const list = await nutri.get(`/clients/${clientId}/documents`);
      expect(list.body).toHaveLength(1);

      const dl = await nutri.get(`/clients/${clientId}/documents/${up.body.id}/file`).buffer(true).parse(binary);
      expect(dl.status).toBe(200);
      expect(dl.headers['content-type']).toContain('application/pdf');
      expect(dl.headers['content-disposition']).toContain("attachment; filename*=UTF-8''hemograma.pdf");
      expect(Buffer.compare(dl.body as Buffer, PDF)).toBe(0);

      const reads = await db(app).asSystem((tx) =>
        tx.select({ n: sql<number>`count(*)::int` }).from(auditLog).where(and(eq(auditLog.entityId, up.body.id), eq(auditLog.action, 'read'))),
      );
      expect(reads[0]!.n).toBe(1);

      const fake = await postRaw(nutri, `/clients/${clientId}/documents?title=Falso`, Buffer.from('no soy un pdf'), 'application/pdf');
      expect(fake.status).toBe(400);

      const del = await nutri.delete(`/clients/${clientId}/documents/${up.body.id}`);
      expect(del.status).toBe(204);
      expect((await nutri.get(`/clients/${clientId}/documents`)).body).toHaveLength(0);
      expect((await nutri.get(`/clients/${clientId}/documents/${up.body.id}/file`)).status).toBe(404);
    });
  });

  describe('Consentimientos', () => {
    it('publica textos versionados y registra otorgar y revocar', async () => {
      const draft = await owner.post('/consent-documents', {
        kind: 'sensitive_data',
        title: 'Datos de salud',
        bodyMd: 'Autorizo el tratamiento de mis datos de salud para mi atención nutricional.',
        effectiveFrom: '2025-01-01',
      });
      expect(draft.status, JSON.stringify(draft.body)).toBe(201);
      expect(draft.body).toMatchObject({ version: 1, publishedAt: null, isPlatformTemplate: false });

      // La nutricionista no ve borradores ni puede usarlos.
      const seen = await nutri.get('/consent-documents');
      expect(seen.body.find((d: { id: string }) => d.id === draft.body.id)).toBeUndefined();
      const early = await nutri.post(`/clients/${clientId}/consents`, { consentDocumentId: draft.body.id, granted: true, method: 'in_person' });
      expect(early.status).toBe(400);

      const pub = await owner.post(`/consent-documents/${draft.body.id}/publish`);
      expect(pub.body.publishedAt).toBeTruthy();
      const locked = await owner.patch(`/consent-documents/${draft.body.id}`, { title: 'Otro' });
      expect(locked.status).toBe(409);
      const v2 = await owner.post('/consent-documents', { kind: 'sensitive_data', title: 'Datos de salud', bodyMd: 'Versión nueva del texto de consentimiento.', effectiveFrom: '2025-06-01' });
      expect(v2.body.version).toBe(2);

      const granted = await nutri.post(`/clients/${clientId}/consents`, { consentDocumentId: draft.body.id, granted: true, method: 'in_person' });
      expect(granted.status, JSON.stringify(granted.body)).toBe(201);
      expect(granted.body.current.sensitive_data).toMatchObject({ granted: true, documentVersion: 1, recordedByName: 'Laura Mora' });

      // La misma decisión dos veces seguidas no deja una fila repetida, ni con dos clics a la vez.
      const again = await nutri.post(`/clients/${clientId}/consents`, { consentDocumentId: draft.body.id, granted: true, method: 'paper' });
      expect(again.status).toBe(409);
      expect(again.body.error.code).toBe('conflict');
      const both = await Promise.all(
        [1, 2].map(() => nutri.post(`/clients/${clientId}/consents`, { consentDocumentId: draft.body.id, granted: false, method: 'paper' })),
      );
      expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
      const revoked = both.find((r) => r.status === 201)!;
      expect(revoked.body.current.sensitive_data.granted).toBe(false);
      expect(revoked.body.history).toHaveLength(2);

      const nutriCreate = await nutri.post('/consent-documents', { kind: 'terms', title: 'X', bodyMd: 'Un texto suficientemente largo.', effectiveFrom: '2025-01-01' });
      expect(nutriCreate.status).toBe(403);
    });
  });

  describe('Permisos y aislamiento', () => {
    it('la asistente no ve datos clínicos pero puede subir documentos', async () => {
      expect((await assistant.get(`/clients/${clientId}/intake`)).status).toBe(403);
      expect((await assistant.get(`/clients/${clientId}/documents`)).status).toBe(403);
      expect((await assistant.post(`/clients/${clientId}/conditions`, { kind: 'disease', name: 'Asma' })).status).toBe(403);
      const up = await postRaw(assistant, `/clients/${clientId}/documents?category=consent&title=Consentimiento%20firmado`, PDF, 'application/pdf');
      expect(up.status, JSON.stringify(up.body)).toBe(201);
      expect((await assistant.get(`/clients/${clientId}/consents`)).status).toBe(200);
    });

    it('la nutricionista no ve el expediente de un cliente que no atiende', async () => {
      expect((await nutri.get(`/clients/${ownerClientId}/intake`)).status).toBe(404);
      expect((await nutri.get(`/clients/${ownerClientId}/consultations`)).status).toBe(404);
      expect((await nutri.post(`/clients/${ownerClientId}/conditions`, { kind: 'disease', name: 'Asma' })).status).toBe(404);
    });

    it('otra organización no llega al expediente', async () => {
      const other = await newOrganization(app, uniq('otra'));
      expect((await other.get(`/clients/${clientId}/intake`)).status).toBe(404);
      expect((await other.get(`/clients/${clientId}/conditions`)).status).toBe(404);
      expect((await other.get(`/clients/${clientId}/documents`)).status).toBe(404);
    });

    it('un cliente archivado no se edita, pero su expediente se puede leer', async () => {
      const c = await nutri.post('/clients', { firstName: 'Ana', lastName: 'Archivada' });
      await nutri.post(`/clients/${c.body.id}/conditions`, { kind: 'disease', name: 'Hipotiroidismo' });
      await nutri.post(`/clients/${c.body.id}/archive`);
      expect((await nutri.put(`/clients/${c.body.id}/intake`, { goals: ['health'] })).status).toBe(409);
      expect((await nutri.post(`/clients/${c.body.id}/conditions`, { kind: 'disease', name: 'Asma' })).status).toBe(409);
      expect((await nutri.get(`/clients/${c.body.id}/conditions`)).body).toHaveLength(1);
    });
  });
});
