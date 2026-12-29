import type { INestApplication } from '@nestjs/common';
import { addDaysIso, buildDayEvents, type ClientDayActivity, dateInZone, dayTotals } from '@sn/shared';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { browser, createTestApp, db, lastMailTo, tokenFromMail, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization, PASSWORD, postRaw } from './helpers';
import { jpegWithExif } from './images';

const today = dateInZone('America/Costa_Rica');

describe('Seguimiento del día (D160)', () => {
  let app: INestApplication;
  let owner: Browser;
  let nutri: Browser;
  let assistant: Browser;
  let other: Browser;
  let portal: Browser;
  let clientId: string;
  let breakfastId: string;

  beforeAll(async () => {
    app = await createTestApp();
    const slug = uniq('dia');
    owner = await newOrganization(app, slug);
    nutri = (await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`)).b;
    assistant = (await inviteAndAccept(app, owner, slug, 'assistant', `asist-${slug}@prueba.test`)).b;
    other = await newOrganization(app, uniq('dia-otra'));

    const email = `${uniq('cli')}@prueba.test`;
    const c = await nutri.post('/clients', { firstName: 'Ana', lastName: 'Seguimiento', email });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    clientId = c.body.id;
    expect((await nutri.post(`/clients/${clientId}/portal-invitation`)).status).toBe(204);
    portal = browser(app, slug);
    expect((await portal.post('/auth/accept-invitation', { token: tokenFromMail(lastMailTo(app, email).text), password: PASSWORD })).status).toBe(200);

    const plan = await nutri.post(`/clients/${clientId}/meal-plans`, {});
    const saved = await nutri.put(`/clients/${clientId}/meal-plans/${plan.body.id}`, {
      title: 'Plan de prueba',
      planType: 'exchanges',
      validFrom: addDaysIso(today, -3),
      waterGoalMl: 2000,
      meals: [
        { mealType: 'breakfast', name: 'Desayuno', exchanges: { starch: 2 }, options: [{ label: 'Gallo pinto', items: [{ description: 'Gallo pinto' }] }] },
        { mealType: 'lunch', name: 'Almuerzo', exchanges: { vegetable: 2 }, options: [{ label: 'Casado', items: [{ description: 'Casado' }] }] },
      ],
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect((await nutri.post(`/clients/${clientId}/meal-plans/${plan.body.id}/publish`)).status).toBe(201);

    const doc = await owner.post('/consent-documents', {
      kind: 'progress_photos',
      title: 'Fotos de progreso',
      bodyMd: 'Autorizo que mi nutricionista guarde fotos de mi avance para compararlas en el tiempo.',
      effectiveFrom: '2025-01-01',
    });
    expect((await owner.post(`/consent-documents/${doc.body.id}/publish`)).status).toBe(201);
    expect((await nutri.post(`/clients/${clientId}/consents`, { consentDocumentId: doc.body.id, granted: true, method: 'in_person' })).status).toBe(201);

    const day = await portal.get('/portal/checklist');
    breakfastId = day.body.meals.find((m: { name: string }) => m.name === 'Desayuno').id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('un día sin nada muestra lo que toca y ningún movimiento', async () => {
    const res = await nutri.get(`/clients/${clientId}/day-activity`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const a = res.body as ClientDayActivity;
    expect(a).toMatchObject({ date: today, today, photos: { consent: true, items: [] }, questionnaires: [], messages: { fromClient: 0, fromTeam: 0, recent: [] } });
    expect(a.training).toEqual({ routineName: null, sessions: [] });
    expect(a.checklist?.meals.map((m) => m.name)).toEqual(['Desayuno', 'Almuerzo']);
    expect(buildDayEvents(a)).toEqual([]);
    expect(dayTotals(a)).toMatchObject({ meals: { done: 0, planned: 2 }, pending: ['Desayuno', 'Almuerzo'], photos: 0, messages: 0, events: 0 });
  });

  it('junta lo que el cliente marcó, las fotos que subió y sus mensajes', async () => {
    expect((await portal.post('/portal/checklist/marks', { date: today, itemType: 'meal', refId: breakfastId, note: 'Con café' })).status).toBe(200);
    expect((await portal.post('/portal/checklist/water', { date: today, quantityMl: 500 })).status).toBe(200);
    const up = await postRaw(portal, `/portal/photos?takenOn=${today}&pose=front`, jpegWithExif(), 'image/jpeg');
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect((await portal.post('/portal/messages', { body: 'Hoy desayuné temprano.' })).status).toBe(201);
    expect((await nutri.post(`/clients/${clientId}/messages`, { body: '¡Muy bien!' })).status).toBe(201);

    const res = await nutri.get(`/clients/${clientId}/day-activity?date=${today}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const a = res.body as ClientDayActivity;
    expect(a.photos?.items).toHaveLength(1);
    expect(a.photos?.items[0]).toMatchObject({ id: up.body.id, pose: 'front', uploadedByClient: true });
    expect(a.messages).toMatchObject({ fromClient: 1, fromTeam: 1, recent: [{ body: 'Hoy desayuné temprano.' }] });

    const events = buildDayEvents(a);
    expect(events.map((e) => e.kind)).toEqual(['meal', 'water', 'photo', 'message']);
    expect(events[0]).toMatchObject({ title: 'Desayuno', detail: 'La cumplió · Con café', tone: 'done' });
    expect(events[1]).toMatchObject({ title: '500 ml de agua' });
    expect(dayTotals(a)).toMatchObject({ meals: { done: 1, planned: 2 }, water: { ml: 500, goalMl: 2000 }, photos: 1, messages: 1, pending: ['Almuerzo'], events: 4 });

    // Ver fotos y mensajes del día queda en la bitácora.
    const audit = await db(app).asSystem((tx) =>
      tx.execute<{ entity_type: string }>(sql`SELECT entity_type FROM audit_log WHERE client_id = ${clientId} AND action = 'read' ORDER BY entity_type`),
    );
    expect(audit.rows.map((r) => r.entity_type)).toEqual(expect.arrayContaining(['messages', 'progress_photos']));
  });

  it('otro día no trae lo de hoy', async () => {
    const res = await nutri.get(`/clients/${clientId}/day-activity?date=${addDaysIso(today, -1)}`);
    expect(res.status).toBe(200);
    const a = res.body as ClientDayActivity;
    expect(a).toMatchObject({ date: addDaysIso(today, -1), today, photos: { items: [] }, messages: { fromClient: 0, fromTeam: 0 } });
    expect(a.checklist?.water.totalMl).toBe(0);
    expect(buildDayEvents(a)).toEqual([]);
  });

  it('cada parte sale solo si se tiene permiso de verla', async () => {
    const res = await assistant.get(`/clients/${clientId}/day-activity`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ checklist: null, training: null, photos: null, questionnaires: null, messages: null });
  });

  it('otra organización no lo ve y la fecha se revisa', async () => {
    expect((await other.get(`/clients/${clientId}/day-activity`)).status).toBe(404);
    expect((await nutri.get(`/clients/${clientId}/day-activity?date=2026-02-30`)).status).toBe(400);
    expect((await portal.get(`/clients/${clientId}/day-activity`)).status).toBe(403);
  });
});
