import type { INestApplication } from '@nestjs/common';
import { bodyDensityDurninWomersley, bodyFatSiri } from '@sn/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog } from '../src/database/schema';
import { createTestApp, db, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization } from './helpers';

type Value = { code: string; value: number; isCalculated: boolean; formulaCode: string | null };
const valueOf = (values: Value[], code: string) => values.find((v) => v.code === code);

describe('Mediciones', () => {
  let app: INestApplication;
  let slug: string;
  let owner: Browser;
  let nutri: Browser;
  let assistant: Browser;
  let clientId: string; // mujer nacida el 12 de abril de 1990
  let ownerClientId: string;
  let firstId: string;

  beforeAll(async () => {
    app = await createTestApp();
    slug = uniq('med');
    owner = await newOrganization(app, slug);
    nutri = (await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`)).b;
    assistant = (await inviteAndAccept(app, owner, slug, 'assistant', `asist-${slug}@prueba.test`)).b;
    const c = await nutri.post('/clients', { firstName: 'María', lastName: 'Solís', sex: 'female', birthDate: '1990-04-12' });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    clientId = c.body.id;
    const oc = await owner.post('/clients', { firstName: 'Pedro', lastName: 'Rojas', primaryMembershipId: null });
    ownerClientId = oc.body.id;
    await nutri.put(`/clients/${clientId}/intake`, { activityLevel: 'moderate' });
  });
  afterAll(async () => {
    await app?.close();
  });

  it('el catálogo trae medidas e indicadores calculados', async () => {
    const res = await nutri.get('/metric-definitions');
    expect(res.status).toBe(200);
    const weight = res.body.find((m: { code: string }) => m.code === 'weight');
    expect(weight).toMatchObject({ unit: 'kg', isCalculated: false, isPlatform: true });
    expect(res.body.find((m: { code: string }) => m.code === 'bmi')).toMatchObject({ isCalculated: true });
  });

  it('guarda las medidas y calcula los indicadores con la fórmula usada', async () => {
    const res = await nutri.post(`/clients/${clientId}/measurements`, {
      measuredAt: '2026-06-01T15:00:00Z',
      notes: 'Primera evaluación',
      values: {
        weight: '65',
        height: 165,
        waist: 72,
        hip: 98,
        biceps_skinfold: 6,
        triceps_skinfold: 15,
        subscapular_skinfold: 12,
        suprailiac_skinfold: 14,
        neck: '',
      },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    firstId = res.body.id;
    const v: Value[] = res.body.values;
    expect(valueOf(v, 'weight')).toMatchObject({ value: 65, isCalculated: false, formulaCode: null });
    expect(valueOf(v, 'neck')).toBeUndefined();
    expect(valueOf(v, 'bmi')!.value).toBeCloseTo(23.8751, 4);
    expect(valueOf(v, 'bmr')).toMatchObject({ value: 1340.25, isCalculated: true, formulaCode: 'mifflin_st_jeor' });
    expect(valueOf(v, 'tdee')).toMatchObject({ formulaCode: 'mifflin_st_jeor*activity_moderate' });
    const fat = bodyFatSiri(bodyDensityDurninWomersley('female', 36, 47)!);
    expect(valueOf(v, 'body_fat_pct_skinfolds')!.value).toBeCloseTo(fat, 3);
    expect(res.body).toMatchObject({ bmrFormula: 'mifflin_st_jeor', formulaSetVersion: '1', skipped: [], usedFallbackHeight: false });
    expect(res.body.professionalName).toBeTruthy();
  });

  it('usa la talla anterior y la otra fórmula de GEB cuando se pide', async () => {
    const own = await nutri.post(`/clients/${clientId}/measurements`, {
      measuredAt: '2026-07-01T15:00:00Z',
      values: { weight: 63.5 },
      bmrFormula: 'harris_benedict',
    });
    expect(own.status, JSON.stringify(own.body)).toBe(201);
    expect(own.body.usedFallbackHeight).toBe(true);
    expect(valueOf(own.body.values, 'bmi')!.value).toBeCloseTo(63.5 / 1.65 ** 2, 3);
    expect(valueOf(own.body.values, 'bmr')!.formulaCode).toBe('harris_benedict');
    expect(own.body.bmrFormula).toBe('harris_benedict');
    expect(valueOf(own.body.values, 'height')).toBeUndefined();
  });

  it('rechaza medidas fuera de rango, desconocidas o calculadas', async () => {
    const res = await nutri.post(`/clients/${clientId}/measurements`, {
      measuredAt: '2026-06-02T15:00:00Z',
      values: { weight: 900, volar: 3, bmi: 22 },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.fields).toMatchObject({
      'values.weight': expect.stringContaining('como máximo'),
      'values.volar': 'Esa medida no existe.',
      'values.bmi': 'Este valor se calcula solo.',
    });
    const empty = await nutri.post(`/clients/${clientId}/measurements`, { measuredAt: '2026-06-02T15:00:00Z', values: { weight: '' } });
    expect(empty.status).toBe(400);
    expect(empty.body.error.fields).toHaveProperty('values');
    const consult = await nutri.post(`/clients/${clientId}/measurements`, {
      measuredAt: '2026-06-02T15:00:00Z',
      values: { weight: 64 },
      consultationId: '0190a0f0-0000-7000-8000-000000000000',
    });
    expect(consult.status).toBe(400);
    expect(consult.body.error.fields).toHaveProperty('consultationId');
  });

  it('lista de la más reciente a la más vieja, por páginas', async () => {
    const p1 = await nutri.get(`/clients/${clientId}/measurements?limit=1`);
    expect(p1.status).toBe(200);
    expect(p1.body.items).toHaveLength(1);
    expect(p1.body.items[0].measuredAt).toBe('2026-07-01T15:00:00.000Z');
    expect(p1.body.items[0].skipped).toBeUndefined();
    const p2 = await nutri.get(`/clients/${clientId}/measurements?limit=1&cursor=${p1.body.nextCursor}`);
    expect(p2.body.items[0].id).toBe(firstId);
    expect(p2.body.nextCursor).toBeNull();
    expect((await nutri.get(`/clients/${clientId}/measurements?cursor=roto`)).status).toBe(400);
  });

  it('corrige una sesión, recalcula y deja la corrección en la bitácora', async () => {
    const res = await nutri.patch(`/clients/${clientId}/measurements/${firstId}`, { values: { weight: 66, hip: '' } });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(valueOf(res.body.values, 'weight')!.value).toBe(66);
    expect(valueOf(res.body.values, 'hip')).toBeUndefined();
    expect(valueOf(res.body.values, 'waist_hip_ratio')).toBeUndefined();
    expect(valueOf(res.body.values, 'height')!.value).toBe(165);
    expect(valueOf(res.body.values, 'bmi')!.value).toBeCloseTo(66 / 1.65 ** 2, 3);
    expect(res.body.bmrFormula).toBe('mifflin_st_jeor');

    const rows = await db(app).asSystem((tx) =>
      tx
        .select({ action: auditLog.action, changes: auditLog.changes })
        .from(auditLog)
        .where(and(eq(auditLog.entityType, 'measurement_values'), eq(auditLog.entityId, firstId))),
    );
    const changes = Object.assign({}, ...rows.map((r) => r.changes));
    expect(changes.weight).toEqual([65, 66]);
    expect(changes.hip).toEqual([98, null]);
    expect(changes.waist_hip_ratio[1]).toBeNull();
    expect(rows.some((r) => r.action === 'delete')).toBe(true);

    const moved = await nutri.patch(`/clients/${clientId}/measurements/${firstId}`, { measuredAt: '2026-05-30T15:00:00Z' });
    expect(moved.status).toBe(200);
    expect(moved.body.measuredAt).toBe('2026-05-30T15:00:00.000Z');
  });

  it('evolución de una métrica y último valor de cada una', async () => {
    const res = await nutri.get(`/clients/${clientId}/measurements/series?metrics=weight,bmi`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body[0]).toEqual({
      code: 'weight',
      points: [
        { measuredAt: '2026-05-30T15:00:00.000Z', value: 66 },
        { measuredAt: '2026-07-01T15:00:00.000Z', value: 63.5 },
      ],
    });
    expect(res.body[1].points).toHaveLength(2);
    const from = await nutri.get(`/clients/${clientId}/measurements/series?metrics=weight&from=2026-06-15`);
    expect(from.body[0].points).toHaveLength(1);
    expect((await nutri.get(`/clients/${clientId}/measurements/series?metrics=volar`)).status).toBe(400);

    const latest = await nutri.get(`/clients/${clientId}/measurements/latest`);
    expect(latest.status).toBe(200);
    const byCode = Object.fromEntries(latest.body.map((l: { code: string }) => [l.code, l]));
    expect(byCode.weight).toMatchObject({ value: 63.5, measuredAt: '2026-07-01T15:00:00.000Z' });
    expect(byCode.height).toMatchObject({ value: 165, measuredAt: '2026-05-30T15:00:00.000Z' });
    expect(byCode.bmr.formulaCode).toBe('harris_benedict');
  });

  it('permisos y aislamiento', async () => {
    expect((await assistant.get(`/clients/${clientId}/measurements`)).status).toBe(403);
    expect((await assistant.get('/metric-definitions')).status).toBe(403);
    expect((await nutri.get(`/clients/${ownerClientId}/measurements`)).status).toBe(404);
    expect((await nutri.get(`/clients/${clientId}/measurements/${firstId}`)).status).toBe(200);
    expect((await nutri.get(`/clients/${ownerClientId}/measurements/${firstId}`)).status).toBe(404);

    const otherSlug = uniq('medotra');
    const other = await newOrganization(app, otherSlug);
    expect((await other.get(`/clients/${clientId}/measurements`)).status).toBe(404);
    expect((await other.get(`/clients/${clientId}/measurements/series?metrics=weight`)).status).toBe(404);

    // Un cliente menor de edad.
    const tc = await nutri.post('/clients', { firstName: 'Luis', lastName: 'Vega', sex: 'male', birthDate: '2011-01-01' });
    expect(tc.status, JSON.stringify(tc.body)).toBe(201);
    const tm = await nutri.post(`/clients/${tc.body.id}/measurements`, {
      measuredAt: '2026-06-01T15:00:00Z',
      values: { weight: 50, height: 160, biceps_skinfold: 5, triceps_skinfold: 9, subscapular_skinfold: 7, suprailiac_skinfold: 8 },
    });
    expect(tm.status, JSON.stringify(tm.body)).toBe(201);
    // Menor de 17: sin % de grasa por pliegues, con la razón.
    expect(valueOf(tm.body.values, 'body_fat_pct_skinfolds')).toBeUndefined();
    expect(tm.body.skipped.map((s: { code: string }) => s.code)).toContain('body_fat_pct_skinfolds');
  });

  it('un cliente archivado no recibe mediciones nuevas', async () => {
    expect((await owner.post(`/clients/${ownerClientId}/archive`, {})).status).toBe(201);
    const res = await owner.post(`/clients/${ownerClientId}/measurements`, { measuredAt: '2026-06-01T15:00:00Z', values: { weight: 80 } });
    expect(res.status).toBe(409);
  });
});
