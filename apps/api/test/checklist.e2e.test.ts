import type { INestApplication } from '@nestjs/common';
import { addDaysIso, dateInZone, weekdayMondayZero } from '@sn/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { browser, createTestApp, db, lastMailTo, tokenFromMail, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization, PASSWORD } from './helpers';

type Day = {
  date: string;
  editable: boolean;
  plan: { id: string; version: number } | null;
  meals: { id: string; name: string; options: { id: string }[]; entry: { status: string; optionId: string | null; note: string | null } | null }[];
  supplements: { id: string; entry: { status: string } | null }[];
  water: { goalMl: number; totalMl: number; entries: { id: string; quantityMl: number }[] };
  summary: { mealsPlanned: number; mealsDone: number; supplementsDone: number; waterMl: number; scorePct: number | null; recorded: boolean };
};

const today = dateInZone('America/Costa_Rica');
const yesterday = addDaysIso(today, -1);
/** Máscara con todos los días menos hoy (lunes = bit 1). */
const notToday = 127 & ~(1 << weekdayMondayZero(today));

async function portalFor(app: INestApplication, inviter: Browser, slug: string, firstName: string): Promise<{ id: string; portal: Browser }> {
  const email = `${uniq('cli')}@prueba.test`;
  const c = await inviter.post('/clients', { firstName, lastName: 'Checklist', email });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  expect((await inviter.post(`/clients/${c.body.id}/portal-invitation`)).status).toBe(204);
  const portal = browser(app, slug);
  const token = tokenFromMail(lastMailTo(app, email).text);
  expect((await portal.post('/auth/accept-invitation', { token, password: PASSWORD })).status).toBe(200);
  return { id: c.body.id, portal };
}

describe('Checklist diario y adherencia', () => {
  let app: INestApplication;
  let owner: Browser;
  let nutri: Browser;
  let assistant: Browser;
  let other: Browser;
  let ana: { id: string; portal: Browser };
  let beto: { id: string; portal: Browser };
  let planId: string;
  let day: Day;

  const breakfast = () => day.meals.find((m) => m.name === 'Desayuno')!;
  const lunch = () => day.meals.find((m) => m.name === 'Almuerzo')!;

  beforeAll(async () => {
    app = await createTestApp();
    const slug = uniq('chk');
    owner = await newOrganization(app, slug);
    nutri = (await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`)).b;
    assistant = (await inviteAndAccept(app, owner, slug, 'assistant', `asist-${slug}@prueba.test`)).b;
    other = await newOrganization(app, uniq('chk-otra'));
    ana = await portalFor(app, nutri, slug, 'Ana');
    beto = await portalFor(app, nutri, slug, 'Beto');

    const created = await nutri.post(`/clients/${ana.id}/meal-plans`, {});
    planId = created.body.id;
    const saved = await nutri.put(`/clients/${ana.id}/meal-plans/${planId}`, {
      title: 'Plan de prueba',
      planType: 'exchanges',
      validFrom: addDaysIso(today, -4),
      waterGoalMl: 2000,
      meals: [
        {
          mealType: 'breakfast',
          name: 'Desayuno',
          exchanges: { starch: 2 },
          options: [
            { label: 'Opción 1', items: [{ description: 'Gallo pinto' }] },
            { label: 'Opción 2', items: [{ description: 'Avena' }] },
          ],
        },
        { mealType: 'lunch', name: 'Almuerzo', exchanges: { vegetable: 2 }, options: [{ label: 'Casado', items: [{ description: 'Casado' }] }] },
        { mealType: 'dinner', name: 'Cena', daysOfWeek: notToday, exchanges: { protein: 1 }, options: [] },
      ],
      supplements: [{ name: 'Vitamina D', dose: '1000 UI' }],
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect((await nutri.post(`/clients/${ana.id}/meal-plans/${planId}/publish`)).status).toBe(201);
  });
  afterAll(async () => {
    await app?.close();
  });

  it('muestra el día con lo que el plan pide hoy', async () => {
    const res = await ana.portal.get('/portal/checklist');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    day = res.body;
    expect(day).toMatchObject({ date: today, editable: true, plan: { id: planId, version: 1 } });
    // La cena no toca hoy.
    expect(day.meals.map((m) => m.name)).toEqual(['Desayuno', 'Almuerzo']);
    expect(day.supplements).toHaveLength(1);
    expect(day.water).toEqual({ goalMl: 2000, totalMl: 0, entries: [] });
    expect(day.summary).toMatchObject({ mealsPlanned: 2, mealsDone: 0, scorePct: 0, recorded: false });
  });

  it('marca una comida con la opción que comió y la puede corregir', async () => {
    const optionId = breakfast().options[1]!.id;
    let res = await ana.portal.post('/portal/checklist/marks', { date: today, itemType: 'meal', refId: breakfast().id, optionId, note: 'Con canela' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    day = res.body;
    expect(breakfast().entry).toMatchObject({ status: 'done', optionId, note: 'Con canela' });
    expect(day.summary).toMatchObject({ mealsDone: 1, recorded: true });

    // Marcar otra vez reemplaza la marca (no se duplica).
    res = await ana.portal.post('/portal/checklist/marks', { date: today, itemType: 'meal', refId: breakfast().id, status: 'skipped', optionId });
    day = res.body;
    expect(breakfast().entry).toMatchObject({ status: 'skipped', optionId: null, note: null });
    expect(day.summary.mealsDone).toBe(0);

    res = await ana.portal.post('/portal/checklist/marks', { date: today, itemType: 'meal', refId: breakfast().id, optionId });
    day = res.body;
    const rows = await db(app).asSystem((tx) =>
      tx.execute<{ n: number }>(`SELECT count(*)::int AS n FROM checklist_entries WHERE client_id = '${ana.id}' AND item_type = 'meal'` as never),
    );
    expect(rows.rows[0]!.n).toBe(1);
  });

  it('rechaza lo que no es del plan de ese día o fuera de los días permitidos', async () => {
    const wrongOption = lunch().options[0]!.id;
    expect((await ana.portal.post('/portal/checklist/marks', { date: today, itemType: 'meal', refId: breakfast().id, optionId: wrongOption })).status).toBe(
      400,
    );
    const plan = (await nutri.get(`/clients/${ana.id}/meal-plans/${planId}`)).body;
    const dinner = plan.meals.find((m: { name: string }) => m.name === 'Cena');
    expect((await ana.portal.post('/portal/checklist/marks', { date: today, itemType: 'meal', refId: dinner.id })).status).toBe(404);
    expect((await ana.portal.post('/portal/checklist/marks', { date: today, itemType: 'supplement', refId: breakfast().id })).status).toBe(404);
    expect((await ana.portal.post('/portal/checklist/marks', { date: addDaysIso(today, 1), itemType: 'meal', refId: breakfast().id })).status).toBe(400);
    expect((await ana.portal.post('/portal/checklist/marks', { date: addDaysIso(today, -3), itemType: 'meal', refId: breakfast().id })).status).toBe(400);
    // Antes del plan no hay nada que marcar.
    const past = await ana.portal.get(`/portal/checklist?date=${addDaysIso(today, -5)}`);
    expect(past.body).toMatchObject({ plan: null, meals: [], editable: false });
  });

  it('suma y quita agua, y desmarca suplementos', async () => {
    const supplement = day.supplements[0]!;
    day = (await ana.portal.post('/portal/checklist/marks', { date: today, itemType: 'supplement', refId: supplement.id })).body;
    expect(day.summary.supplementsDone).toBe(1);
    day = (await ana.portal.post('/portal/checklist/unmark', { date: today, itemType: 'supplement', refId: supplement.id })).body;
    expect(day.summary.supplementsDone).toBe(0);
    expect(day.supplements[0]!.entry).toBeNull();
    day = (await ana.portal.post('/portal/checklist/marks', { date: today, itemType: 'supplement', refId: supplement.id })).body;

    for (const ml of [500, 500, 250]) {
      const res = await ana.portal.post('/portal/checklist/water', { date: today, quantityMl: ml });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      day = res.body;
    }
    expect(day.water.totalMl).toBe(1250);
    const last = day.water.entries.find((w) => w.quantityMl === 250)!;
    const removed = await ana.portal.delete(`/portal/checklist/water/${last.id}?date=${today}`);
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    day = removed.body;
    expect(day.water.totalMl).toBe(1000);
    expect((await ana.portal.delete(`/portal/checklist/water/${last.id}?date=${today}`)).status).toBe(404);
    expect((await ana.portal.post('/portal/checklist/water', { date: today, quantityMl: 10 })).status).toBe(400);

    // Desayuno sí, almuerzo no, suplemento sí, agua a la mitad: 0,6·0,5 + 0,15·1 + 0,25·0,5 = 57,5 %.
    expect(day.summary.scorePct).toBe(57.5);
  });

  it('guarda el resumen del día con la fórmula usada', async () => {
    const res = await db(app).asSystem((tx) =>
      tx.execute<{ meals_done: number; water_ml: number; score_pct: string; score_formula: string }>(
        `SELECT meals_done, water_ml, score_pct, score_formula FROM daily_adherence WHERE client_id = '${ana.id}' AND day = '${today}'` as never,
      ),
    );
    expect(res.rows[0]).toMatchObject({ meals_done: 1, water_ml: 1000, score_pct: '57.50', score_formula: 'adherence-v1' });
  });

  it('el profesional ve el día y la adherencia, sin poder marcar', async () => {
    const res = await nutri.get(`/clients/${ana.id}/checklist`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ editable: false, summary: { scorePct: 57.5 } });
    expect(res.body.meals[0].entry).toMatchObject({ status: 'done', optionId: breakfast().options[1]!.id });

    // Ayer marcó el desayuno; los días anteriores no marcó nada.
    const meal = res.body.meals[0];
    expect((await ana.portal.post('/portal/checklist/marks', { date: yesterday, itemType: 'meal', refId: meal.id })).status).toBe(200);

    const adh = await nutri.get(`/clients/${ana.id}/adherence?from=${addDaysIso(today, -6)}&to=${addDaysIso(today, 3)}`);
    expect(adh.status, JSON.stringify(adh.body)).toBe(200);
    const days = adh.body.days as {
      day: string;
      scorePct: number | null;
      recorded: boolean;
      mealPlanId: string | null;
      isToday: boolean;
      mealsPlanned: number;
    }[];
    // No llega al futuro.
    expect(days.map((d) => d.day)).toEqual([-6, -5, -4, -3, -2, -1, 0].map((n) => addDaysIso(today, n)));
    expect(days.slice(0, 2).every((d) => d.mealPlanId === null && d.scorePct === null)).toBe(true);
    expect(days.slice(2, 5).every((d) => d.mealPlanId === planId && d.scorePct === 0 && !d.recorded && d.mealsPlanned >= 2)).toBe(true);
    expect(days[5]).toMatchObject({ recorded: true, isToday: false });
    expect(days[5]!.scorePct).toBeGreaterThan(0);
    expect(days[6]).toMatchObject({ isToday: true, scorePct: 57.5 });
    expect(adh.body.daysCounted).toBe(4);
    expect(adh.body.formula).toBe('adherence-v1');

    // El cliente ve lo mismo desde su portal.
    const mine = await ana.portal.get(`/portal/adherence?from=${addDaysIso(today, -6)}&to=${today}`);
    expect(mine.body.averagePct).toBe(adh.body.averagePct);
  });

  it('cada quien solo llega a lo suyo', async () => {
    expect((await assistant.get(`/clients/${ana.id}/checklist`)).status).toBe(403);
    expect((await other.get(`/clients/${ana.id}/checklist`)).status).toBe(404);
    expect((await other.get(`/clients/${ana.id}/adherence?from=${today}&to=${today}`)).status).toBe(404);
    expect((await ana.portal.get(`/clients/${ana.id}/checklist`)).status).toBe(403);
    expect((await nutri.get('/portal/checklist')).status).toBe(403);

    // Beto no tiene plan, no ve el de Ana ni puede marcar sus comidas.
    const beto1 = await beto.portal.get('/portal/checklist');
    expect(beto1.body).toMatchObject({ plan: null, meals: [], summary: { recorded: false } });
    expect((await beto.portal.post('/portal/checklist/marks', { date: today, itemType: 'meal', refId: breakfast().id })).status).toBe(409);
    const water = (await ana.portal.get('/portal/checklist')).body.water.entries[0];
    expect((await beto.portal.delete(`/portal/checklist/water/${water.id}?date=${today}`)).status).toBe(404);
    const betoAdh = await beto.portal.get(`/portal/adherence?from=${addDaysIso(today, -6)}&to=${today}`);
    expect(betoAdh.body.days.every((d: { recorded: boolean; mealPlanId: string | null }) => !d.recorded && d.mealPlanId === null)).toBe(true);
  });

  it('limita el rango de la adherencia', async () => {
    expect((await nutri.get(`/clients/${ana.id}/adherence?from=2025-01-01&to=2026-12-31`)).status).toBe(400);
    expect((await nutri.get(`/clients/${ana.id}/adherence?from=${today}&to=${yesterday}`)).status).toBe(400);
  });

  it('con una versión nueva, ayer sigue con el plan anterior y hoy con el nuevo', async () => {
    const v2 = await nutri.post(`/clients/${ana.id}/meal-plans`, { fromId: planId });
    expect((await nutri.post(`/clients/${ana.id}/meal-plans/${v2.body.id}/publish`)).status).toBe(201);
    const t = await ana.portal.get('/portal/checklist');
    expect(t.body.plan).toMatchObject({ id: v2.body.id, version: 2 });
    // Las marcas de hoy eran del desayuno del plan anterior: el nuevo empieza sin marcas.
    expect(t.body.summary.mealsDone).toBe(0);
    const y = await ana.portal.get(`/portal/checklist?date=${yesterday}`);
    expect(y.body.plan).toMatchObject({ id: planId, version: 1 });
    expect(y.body.summary.mealsDone, JSON.stringify(y.body)).toBe(1);
  });
  it('los medicamentos y suplementos con días van en el checklist; sin días solo quedan anotados (D156)', async () => {
    // El suplemento del plan quedó en «Medicamentos y suplementos».
    const meds = (await nutri.get(`/clients/${ana.id}/medications`)).body as { id: string; name: string; daysOfWeek: number | null }[];
    expect(meds.map((m) => [m.name, m.daysOfWeek])).toEqual([['Vitamina D', 127]]);
    const noted = await nutri.post(`/clients/${ana.id}/medications`, { kind: 'medication', name: 'Loratadina' });
    expect(noted.body.daysOfWeek).toBeNull();
    const med = await nutri.post(`/clients/${ana.id}/medications`, { kind: 'medication', name: 'Metformina', dose: '500 mg', timingNote: 'con la cena', daysOfWeek: 127 });
    expect(med.status, JSON.stringify(med.body)).toBe(201);

    let res = await ana.portal.get('/portal/checklist');
    expect(res.body.supplements.map((s: { name: string; kind: string }) => [s.name, s.kind])).toEqual([
      ['Metformina', 'medication'],
      ['Vitamina D', 'supplement'],
    ]);
    res = await ana.portal.post('/portal/checklist/marks', { date: today, itemType: 'supplement', refId: med.body.id, status: 'done' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    res = await ana.portal.post('/portal/checklist/unmark', { date: today, itemType: 'supplement', refId: med.body.id });
    expect(res.status).toBe(200);

    // «Ya no lo toma» lo saca desde hoy.
    expect((await nutri.patch(`/clients/${ana.id}/medications/${med.body.id}`, { isActive: false })).status).toBe(200);
    res = await ana.portal.get('/portal/checklist');
    expect(res.body.supplements.map((s: { name: string }) => s.name)).toEqual(['Vitamina D']);
  });
  it('varios vasos de agua al mismo tiempo quedan todos en el resumen del día', async () => {
    const date = yesterday;
    const before = (await ana.portal.get(`/portal/checklist?date=${date}`)).body.water.totalMl as number;
    const results = await Promise.all([250, 250, 500, 250].map((ml) => ana.portal.post('/portal/checklist/water', { date, quantityMl: ml })));
    for (const r of results) expect(r.status, JSON.stringify(r.body)).toBe(200);
    const adh = await nutri.get(`/clients/${ana.id}/adherence?from=${date}&to=${date}`);
    expect(adh.body.days[0].waterMl).toBe(before + 1250);
  });
});
