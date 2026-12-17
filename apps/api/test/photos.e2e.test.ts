import type { INestApplication } from '@nestjs/common';
import { addDaysIso, dateInZone, PHOTO_RULES } from '@sn/shared';
import { and, eq, sql } from 'drizzle-orm';
import type request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readZip } from '../src/common/zip/zip';
import { auditLog } from '../src/database/schema';
import { PrivacyService } from '../src/modules/privacy/privacy.service';
import { browser, createTestApp, db, lastMailTo, tokenFromMail, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization, PASSWORD, postRaw } from './helpers';
import { jpegWithExif, pngWithText } from './images';

function binary(res: request.Response, cb: (err: Error | null, body: Buffer) => void) {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
}

type Photo = { id: string; takenOn: string; pose: string; uploadedByClient: boolean; uploadedByName: string | null; canRetire: boolean };

describe('Fotos de progreso', () => {
  let app: INestApplication;
  let slug: string;
  let owner: Browser;
  let nutri: Browser;
  let assistant: Browser;
  let other: Browser;
  let portal: Browser;
  let clientId: string;
  let consentDocId: string;
  let teamPhotoId: string;
  let clientPhotoId: string;
  const today = dateInZone('America/Costa_Rica');

  beforeAll(async () => {
    app = await createTestApp();
    slug = uniq('fotos');
    owner = await newOrganization(app, slug);
    nutri = (await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`)).b;
    assistant = (await inviteAndAccept(app, owner, slug, 'assistant', `asist-${slug}@prueba.test`)).b;
    other = await newOrganization(app, uniq('fotos-otra'));

    const team = await owner.get('/members');
    const nutriMember = (team.body as Array<{ id: string; email: string }>).find((m) => m.email.startsWith('nutri-'))!;
    const email = `${uniq('cli')}@prueba.test`;
    const c = await owner.post('/clients', { firstName: 'Ana', lastName: 'Fotos', email, primaryMembershipId: nutriMember.id });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    clientId = c.body.id;
    expect((await owner.post(`/clients/${clientId}/portal-invitation`)).status).toBe(204);
    portal = browser(app, slug);
    expect((await portal.post('/auth/accept-invitation', { token: tokenFromMail(lastMailTo(app, email).text), password: PASSWORD })).status).toBe(200);

    const doc = await owner.post('/consent-documents', {
      kind: 'progress_photos',
      title: 'Fotos de progreso',
      bodyMd: 'Autorizo que mi nutricionista guarde fotos de mi avance para compararlas en el tiempo.',
      effectiveFrom: '2025-01-01',
    });
    expect(doc.status, JSON.stringify(doc.body)).toBe(201);
    consentDocId = doc.body.id;
    expect((await owner.post(`/consent-documents/${consentDocId}/publish`)).status).toBe(201);
  });

  async function orgOf(id: string): Promise<string> {
    const [row] = (await db(app).asSystem((tx) => tx.execute<{ organization_id: string }>(sql`SELECT organization_id FROM clients WHERE id = ${id}`))).rows;
    return row!.organization_id;
  }

  afterAll(async () => {
    await app?.close();
  });

  it('sin consentimiento no se ven ni se suben fotos', async () => {
    const list = await nutri.get(`/clients/${clientId}/photos`);
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    expect(list.body).toEqual({ consent: false, items: [], nextCursor: null });
    const up = await postRaw(nutri, `/clients/${clientId}/photos?takenOn=${today}&pose=front`, jpegWithExif(), 'image/jpeg');
    expect(up.status).toBe(409);
    expect(up.body.error.message).toContain('consentimiento');

    expect((await portal.get('/portal/photos')).body).toEqual({ consent: false, items: [], nextCursor: null });
    expect((await postRaw(portal, `/portal/photos?takenOn=${today}`, jpegWithExif(), 'image/jpeg')).status).toBe(409);
  });

  it('con consentimiento el equipo sube una foto sin la ubicación ni los datos del teléfono', async () => {
    const granted = await nutri.post(`/clients/${clientId}/consents`, { consentDocumentId: consentDocId, granted: true, method: 'in_person' });
    expect(granted.status, JSON.stringify(granted.body)).toBe(201);

    const up = await postRaw(nutri, `/clients/${clientId}/photos?takenOn=${addDaysIso(today, -30)}&pose=front&notes=${encodeURIComponent('Inicio')}`, jpegWithExif(), 'image/jpeg');
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect(up.body).toMatchObject({ takenOn: addDaysIso(today, -30), pose: 'front', notes: 'Inicio', uploadedByClient: false, canRetire: true, mimeType: 'image/jpeg' });
    expect(up.body.uploadedByName).toBeTruthy();
    teamPhotoId = up.body.id;

    const file = await nutri.get(`/clients/${clientId}/photos/${teamPhotoId}/file`).buffer(true).parse(binary);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('image/jpeg');
    expect(file.headers['cache-control']).toBe('private, no-store');
    const text = (file.body as Buffer).toString('latin1');
    expect(text).not.toContain('GPS');
    expect(text).not.toContain('Exif');
    expect(text).toContain('JFIF');
  });

  it('el cliente ve las fotos y sube las suyas; solo retira las que subió', async () => {
    const up = await postRaw(portal, `/portal/photos?takenOn=${today}&pose=side`, pngWithText(), 'image/png');
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect(up.body).toMatchObject({ pose: 'side', uploadedByClient: true, uploadedByName: null, canRetire: true });
    clientPhotoId = up.body.id;
    const own = await portal.get(`/portal/photos/${clientPhotoId}/file`).buffer(true).parse(binary);
    expect((own.body as Buffer).toString('latin1')).not.toContain('tEXt');

    const list = await portal.get('/portal/photos');
    expect(list.body.consent).toBe(true);
    expect((list.body.items as Photo[]).map((p) => p.id)).toEqual([clientPhotoId, teamPhotoId]);
    expect((list.body.items as Photo[])[1]).toMatchObject({ uploadedByClient: false, canRetire: false });

    expect((await portal.delete(`/portal/photos/${teamPhotoId}`)).status).toBe(403);
    expect((await portal.get(`/portal/photos/${teamPhotoId}/file`)).status).toBe(200);

    const team = await nutri.get(`/clients/${clientId}/photos`);
    expect((team.body.items as Photo[]).find((p) => p.id === clientPhotoId)).toMatchObject({ uploadedByClient: true });
    expect((await nutri.get(`/clients/${clientId}/photos?pose=front`)).body.items).toHaveLength(1);
  });

  it('revisa la imagen y la fecha', async () => {
    const future = await postRaw(nutri, `/clients/${clientId}/photos?takenOn=${addDaysIso(today, 2)}`, jpegWithExif(), 'image/jpeg');
    expect(future.status).toBe(400);
    expect(future.body.error.fields).toMatchObject({ takenOn: 'La fecha de la foto no puede ser futura.' });
    const old = await postRaw(nutri, `/clients/${clientId}/photos?takenOn=${addDaysIso(today, -PHOTO_RULES.maxDaysBack - 1)}`, jpegWithExif(), 'image/jpeg');
    expect(old.status).toBe(400);
    expect((await postRaw(nutri, `/clients/${clientId}/photos?takenOn=2026-02-30`, jpegWithExif(), 'image/jpeg')).status).toBe(400);
    expect((await postRaw(nutri, `/clients/${clientId}/photos?takenOn=${today}&pose=arriba`, jpegWithExif(), 'image/jpeg')).status).toBe(400);
    expect((await postRaw(nutri, `/clients/${clientId}/photos?takenOn=${today}`, Buffer.from('%PDF-1.4 no soy foto'), 'application/pdf')).status).toBe(400);
    const cut = await postRaw(nutri, `/clients/${clientId}/photos?takenOn=${today}`, jpegWithExif().subarray(0, 40), 'image/jpeg');
    expect(cut.status).toBe(400);
    expect(cut.body.error.message).toContain('dañada');
  });

  it('pagina de a 60 fotos, de la más reciente', async () => {
    for (let i = 1; i <= PHOTO_RULES.pageSize; i++) {
      const res = await postRaw(nutri, `/clients/${clientId}/photos?takenOn=${addDaysIso(today, -100 - i)}&pose=back`, jpegWithExif(), 'image/jpeg');
      expect(res.status).toBe(201);
    }
    const first = await nutri.get(`/clients/${clientId}/photos`);
    expect(first.body.items).toHaveLength(PHOTO_RULES.pageSize);
    expect(first.body.nextCursor).toBeTruthy();
    const second = await nutri.get(`/clients/${clientId}/photos?cursor=${first.body.nextCursor}`);
    expect(second.body.items).toHaveLength(2);
    expect(second.body.nextCursor).toBeNull();
    expect((second.body.items as Photo[]).at(-1)!.takenOn).toBe(addDaysIso(today, -100 - PHOTO_RULES.pageSize));
    expect((await nutri.get(`/clients/${clientId}/photos?cursor=basura`)).status).toBe(400);
  });

  it('ver las fotos queda en la bitácora', async () => {
    const orgId = await orgOf(clientId);
    const rows = await db(app).asSystem((tx) =>
      tx.select().from(auditLog).where(and(eq(auditLog.organizationId, orgId), eq(auditLog.entityType, 'progress_photos'), eq(auditLog.action, 'read'))),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.clientId === clientId)).toBe(true);
  });

  it('solo el equipo que atiende al cliente, con el permiso, ve las fotos', async () => {
    expect((await assistant.get(`/clients/${clientId}/photos`)).status).toBe(403);
    expect((await postRaw(assistant, `/clients/${clientId}/photos?takenOn=${today}`, jpegWithExif(), 'image/jpeg')).status).toBe(403);
    expect((await other.get(`/clients/${clientId}/photos`)).status).toBe(404);
    expect((await other.get(`/clients/${clientId}/photos/${teamPhotoId}/file`)).status).toBe(404);
    expect((await portal.get(`/clients/${clientId}/photos`)).status).toBe(403);

    // La nutricionista no ve las fotos de un cliente que no atiende.
    const owned = await owner.post('/clients', { firstName: 'Beto', lastName: 'Ajeno' });
    expect(owned.status).toBe(201);
    expect((await nutri.get(`/clients/${owned.body.id}/photos`)).status).toBe(404);
  });

  it('la exportación de datos del titular trae las fotos', async () => {
    const privacy = app.get(PrivacyService);
    const orgId = await orgOf(clientId);
    const zip = readZip((await db(app).asSystem(() => privacy.buildClientArchive(orgId, clientId, new Date()), { orgId })).body);
    const names = [...zip.keys()];
    expect(names).toContain(`fotos/${today}-side.png`);
    expect(names).toContain(`fotos/${addDaysIso(today, -30)}-front.jpg`);
    const data = JSON.parse(zip.get('datos.json')!.toString('utf8'));
    expect(data.fotos_de_progreso.find((f: { nota: string | null }) => f.nota === 'Inicio')).toMatchObject({ pose: 'front', fecha: addDaysIso(today, -30) });
  });

  it('al retirar el consentimiento el equipo deja de verlas; el cliente sigue viendo las suyas', async () => {
    expect((await nutri.delete(`/clients/${clientId}/photos/${clientPhotoId}`)).status).toBe(204);
    expect((await portal.get(`/portal/photos/${clientPhotoId}/file`)).status).toBe(404);

    const revoked = await nutri.post(`/clients/${clientId}/consents`, { consentDocumentId: consentDocId, granted: false, method: 'paper' });
    expect(revoked.status).toBe(201);
    expect((await nutri.get(`/clients/${clientId}/photos`)).body).toEqual({ consent: false, items: [], nextCursor: null });
    expect((await nutri.get(`/clients/${clientId}/photos/${teamPhotoId}/file`)).status).toBe(403);

    const mine = await portal.get('/portal/photos');
    expect(mine.body.consent).toBe(false);
    expect(mine.body.items.length).toBeGreaterThan(0);
    expect((await postRaw(portal, `/portal/photos?takenOn=${today}`, jpegWithExif(), 'image/jpeg')).status).toBe(409);
  });
});
