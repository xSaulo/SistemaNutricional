import type { INestApplication } from '@nestjs/common';
import { DEVICE_REPORT_RULES } from '@sn/shared';
import { sql } from 'drizzle-orm';
import type request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readZip } from '../src/common/zip/zip';
import { PrivacyService } from '../src/modules/privacy/privacy.service';
import { createTestApp, db, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization, postRaw } from './helpers';
import { INBODY_ES, textPdf } from './pdf';

function binary(res: request.Response, cb: (err: Error | null, body: Buffer) => void) {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
}

const CSV_HEADER = 'Name,Test Date / Time,Weight(kg),Skeletal Muscle Mass(kg),Percent Body Fat(%),Visceral Fat Level';

describe('Reportes de InBody', () => {
  let app: INestApplication;
  let slug: string;
  let owner: Browser;
  let nutri: Browser;
  let assistant: Browser;
  let other: Browser;
  let clientId: string;
  let reportId: string;

  beforeAll(async () => {
    app = await createTestApp();
    slug = uniq('inbody');
    owner = await newOrganization(app, slug);
    nutri = (await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`)).b;
    assistant = (await inviteAndAccept(app, owner, slug, 'assistant', `asist-${slug}@prueba.test`)).b;
    other = await newOrganization(app, uniq('inbody-otra'));
    const c = await nutri.post('/clients', { firstName: 'Lucía', lastName: 'Equipo', sex: 'female', birthDate: '1990-04-12' });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    clientId = c.body.id;
  });
  afterAll(async () => {
    await app?.close();
  });

  async function orgOf(id: string): Promise<string> {
    const [row] = (await db(app).asSystem((tx) => tx.execute<{ organization_id: string }>(sql`SELECT organization_id FROM clients WHERE id = ${id}`))).rows;
    return row!.organization_id;
  }

  it('subir el PDF lee los valores y los deja por revisar, sin tocar las mediciones', async () => {
    const res = await postRaw(nutri, `/clients/${clientId}/device-reports?name=${encodeURIComponent('resultado.pdf')}`, textPdf(INBODY_ES), 'application/pdf');
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    reportId = res.body.id;
    expect(res.body).toMatchObject({
      status: 'needs_review',
      formatName: 'InBody · Hoja de resultados (PDF)',
      originalName: 'resultado.pdf',
      mimeType: 'application/pdf',
      measurementSessionId: null,
    });
    expect(res.body.extracted.values).toMatchObject({ weight: 66.8, muscle_mass_kg: 24.1, body_fat_pct: 33.5, visceral_fat_level: 9, bmr_device: 1288 });
    expect(res.body.extracted.measuredAtLocal).toBe('2026-12-10T09:15');
    const m = await nutri.get(`/clients/${clientId}/measurements`);
    expect(m.body.items).toHaveLength(0);

    const file = await nutri.agent.get(`/api/clients/${clientId}/device-reports/${reportId}/file`).set('Host', nutri.host).buffer(true).parse(binary);
    expect(file.status).toBe(200);
    expect(file.headers['cache-control']).toBe('private, no-store');
    expect((file.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('confirmar con los valores corregidos crea la toma de medidas', async () => {
    const res = await nutri.post(`/clients/${clientId}/device-reports/${reportId}/confirm`, {
      measuredAt: '2026-12-10T15:15:00Z',
      values: { weight: 66.8, height: 165, muscle_mass_kg: 24.3, body_fat_pct: 33.5, visceral_fat_level: 9, bmr_device: 1288 },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ status: 'confirmed', measuredAt: '2026-12-10T15:15:00.000Z' });
    expect(res.body.reviewedByName).toBeTruthy();
    const session = await nutri.get(`/clients/${clientId}/measurements/${res.body.measurementSessionId}`);
    expect(session.status).toBe(200);
    expect(session.body.source).toBe('device_report');
    const values = Object.fromEntries((session.body.values as Array<{ code: string; value: number }>).map((v) => [v.code, v.value]));
    expect(values.muscle_mass_kg).toBe(24.3);
    expect(values.bmi).toBeCloseTo(24.54, 1);
    expect(values.fat_mass_kg).toBeCloseTo(22.38, 1);

    const again = await nutri.post(`/clients/${clientId}/device-reports/${reportId}/confirm`, { measuredAt: '2026-12-10T15:15:00Z', values: { weight: 66 } });
    expect(again.status).toBe(409);
    expect((await nutri.post(`/clients/${clientId}/device-reports/${reportId}/discard`)).status).toBe(409);
  });

  it('confirmar revisa los valores como cualquier medición', async () => {
    const up = await postRaw(nutri, `/clients/${clientId}/device-reports`, textPdf(INBODY_ES), 'application/pdf');
    const bad = await nutri.post(`/clients/${clientId}/device-reports/${up.body.id}/confirm`, { measuredAt: '2026-12-10T15:15:00Z', values: { weight: 900 } });
    expect(bad.status).toBe(400);
    const empty = await nutri.post(`/clients/${clientId}/device-reports/${up.body.id}/confirm`, { measuredAt: '2026-12-10T15:15:00Z', values: {} });
    expect(empty.status).toBe(400);
    const discarded = await nutri.post(`/clients/${clientId}/device-reports/${up.body.id}/discard`);
    expect(discarded.status).toBe(200);
    expect(discarded.body.status).toBe('discarded');
  });

  it('el CSV de LookinBody con una medición se lee; con varias personas no se guarda', async () => {
    const one = await postRaw(nutri, `/clients/${clientId}/device-reports`, Buffer.from(`${CSV_HEADER}\nX,20261201080000,67.1,24.0,34.0,9\n`), 'text/csv');
    expect(one.status, JSON.stringify(one.body)).toBe(201);
    expect(one.body).toMatchObject({ formatName: 'InBody · Exportación de LookinBody (CSV)', mimeType: 'text/csv' });
    expect(one.body.extracted.values).toEqual({ weight: 67.1, muscle_mass_kg: 24, body_fat_pct: 34, visceral_fat_level: 9 });

    const before = (await nutri.get(`/clients/${clientId}/device-reports`)).body.items.length;
    const many = await postRaw(nutri, `/clients/${clientId}/device-reports`, Buffer.from(`${CSV_HEADER}\nA,20261201080000,67,24,34,9\nB,20261201090000,80,30,25,8\n`), 'text/csv');
    expect(many.status).toBe(400);
    expect(many.body.error.message).toContain('2 mediciones');
    expect((await nutri.get(`/clients/${clientId}/device-reports`)).body.items.length).toBe(before);
  });

  it('valores fuera de rango no se proponen y un PDF sin texto pide anotarlos a mano', async () => {
    const odd = await postRaw(nutri, `/clients/${clientId}/device-reports`, textPdf(['Peso (kg) 950.0', 'PGC 30.1 %']), 'application/pdf');
    expect(odd.status).toBe(201);
    expect(odd.body.extracted.values).toEqual({ body_fat_pct: 30.1 });
    expect(odd.body.extracted.warnings.some((w: string) => w.includes('fuera de rango'))).toBe(true);
    const blank = await postRaw(nutri, `/clients/${clientId}/device-reports`, textPdf([]), 'application/pdf');
    expect(blank.status).toBe(201);
    expect(blank.body.extracted.values).toEqual({});
    expect(blank.body.extracted.warnings[0]).toMatch(/imagen escaneada/);
  });

  it('rechaza archivos que no son de InBody o están dañados', async () => {
    expect((await postRaw(nutri, `/clients/${clientId}/device-reports`, Buffer.from('hola,mundo\n1,2\n'), 'text/csv')).status).toBe(400);
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    expect((await postRaw(nutri, `/clients/${clientId}/device-reports`, png, 'image/png')).status).toBe(400);
    const broken = await postRaw(nutri, `/clients/${clientId}/device-reports`, Buffer.from('%PDF-1.4\nbasura'), 'application/pdf');
    expect(broken.status).toBe(400);
    expect(broken.body.error.message).toMatch(/PDF/);
  });

  it('pagina por cursor', async () => {
    const orgId = await orgOf(clientId);
    const fileId = (
      await db(app).asSystem((tx) => tx.execute<{ file_id: string }>(sql`SELECT file_id FROM device_reports WHERE id = ${reportId}`), { orgId })
    ).rows[0]!.file_id;
    await db(app).asSystem(
      (tx) =>
        tx.execute(sql`
          INSERT INTO device_reports (organization_id, client_id, file_id, status, created_at)
          SELECT ${orgId}, ${clientId}, ${fileId}, 'discarded', now() - make_interval(mins => g)
            FROM generate_series(1, ${DEVICE_REPORT_RULES.pageSize + 3}) g`),
      { orgId },
    );
    const first = await nutri.get(`/clients/${clientId}/device-reports`);
    expect(first.body.items).toHaveLength(DEVICE_REPORT_RULES.pageSize);
    const second = await nutri.get(`/clients/${clientId}/device-reports?cursor=${first.body.nextCursor}`);
    expect(second.status).toBe(200);
    const ids = new Set([...first.body.items, ...second.body.items].map((r: { id: string }) => r.id));
    expect(ids.size).toBe(first.body.items.length + second.body.items.length);
    expect((await nutri.get(`/clients/${clientId}/device-reports?cursor=nada`)).status).toBe(400);
  });

  it('permisos: la asistente no ve datos clínicos; otra organización no ve nada', async () => {
    expect((await assistant.get(`/clients/${clientId}/device-reports`)).status).toBe(403);
    expect((await postRaw(assistant, `/clients/${clientId}/device-reports`, textPdf(INBODY_ES), 'application/pdf')).status).toBe(403);
    expect((await other.get(`/clients/${clientId}/device-reports`)).status).toBe(404);
    expect((await other.get(`/clients/${clientId}/device-reports/${reportId}/file`)).status).toBe(404);
  });

  it('los reportes van en la exportación de datos del cliente', async () => {
    const privacy = app.get(PrivacyService);
    const orgId = await orgOf(clientId);
    const zip = readZip((await db(app).asSystem(() => privacy.buildClientArchive(orgId, clientId, new Date()), { orgId })).body);
    const names = [...zip.keys()];
    expect(names.some((n) => n.startsWith('equipos/') && n.endsWith('-inbody.pdf'))).toBe(true);
    expect(names.some((n) => n.endsWith('-inbody.csv'))).toBe(true);
    const data = JSON.parse(zip.get('datos.json')!.toString('utf8'));
    expect(data.reportes_de_equipos.some((r: { estado: string }) => r.estado === 'confirmed')).toBe(true);
  });
});
