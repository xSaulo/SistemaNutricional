import type { INestApplication } from '@nestjs/common';
import { addDaysIso, type ChecklistDay, dateInZone, dayNutrition } from '@sn/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { browser, createTestApp, db, lastMailTo, tokenFromMail, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization, PASSWORD } from './helpers';

const today = dateInZone('America/Costa_Rica');

async function portalFor(app: INestApplication, inviter: Browser, slug: string): Promise<{ id: string; portal: Browser }> {
  const email = `${uniq('cli')}@prueba.test`;
  const c = await inviter.post('/clients', { firstName: 'Eva', lastName: 'Alimentos', email });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  expect((await inviter.post(`/clients/${c.body.id}/portal-invitation`)).status).toBe(204);
  const portal = browser(app, slug);
  const token = tokenFromMail(lastMailTo(app, email).text);
  expect((await portal.post('/auth/accept-invitation', { token, password: PASSWORD })).status).toBe(200);
  return { id: c.body.id, portal };
}

/** Check por alimento y calorías del día en el portal (D163). */
describe('Check por alimento y calorías del día', () => {
  let app: INestApplication;
  let nutri: Browser;
  let eva: { id: string; portal: Browser };
  let day: ChecklistDay;
  const breakfast = () => day.meals.find((m) => m.name === 'Desayuno')!;
  const lunch = () => day.meals.find((m) => m.name === 'Almuerzo')!;
  const foodRows = async () =>
    (
      await db(app).asSystem((tx) =>
        tx.execute<{ n: number }>(`SELECT count(*)::int AS n FROM checklist_entries WHERE client_id = '${eva.id}' AND item_type = 'food'` as never),
      )
    ).rows[0]!.n;
  const toggle = async (mealId: string, itemId: string, checked: boolean) => {
    const res = await eva.portal.post('/portal/checklist/foods', { date: today, mealId, itemId, checked });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    day = res.body;
    return day;
  };

  beforeAll(async () => {
    app = await createTestApp();
    const slug = uniq('alim');
    const owner = await newOrganization(app, slug);
    nutri = (await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`)).b;
    eva = await portalFor(app, nutri, slug);

    const foods = (await nutri.get('/foods?q=arroz')).body.items as { id: string; name: string; kcal100g: number | null }[];
    const eggs = (await nutri.get('/foods?q=huevo')).body.items as { id: string; kcal100g: number | null }[];
    const rice = foods.find((f) => (f.kcal100g ?? 0) > 0)!;
    const egg = eggs.find((f) => (f.kcal100g ?? 0) > 0)!;
    expect(rice && egg).toBeTruthy();

    const created = await nutri.post(`/clients/${eva.id}/meal-plans`, {});
    const planId = created.body.id;
    const saved = await nutri.put(`/clients/${eva.id}/meal-plans/${planId}`, {
      title: 'Plan con alimentos',
      planType: 'menu',
      validFrom: addDaysIso(today, -3),
      energyKcal: 1800,
      proteinG: 90,
      meals: [
        {
          mealType: 'breakfast',
          name: 'Desayuno',
          options: [
            {
              label: 'Opción 1',
              items: [
                { foodId: egg.id, quantity: 100, unit: 'g' },
                { foodId: rice.id, quantity: 150, unit: 'g' },
                { description: 'Café negro' },
              ],
            },
            { label: 'Opción 2', items: [{ foodId: rice.id, quantity: 200, unit: 'g' }] },
          ],
        },
        { mealType: 'lunch', name: 'Almuerzo', options: [{ label: 'Casado', items: [{ foodId: rice.id, quantity: 100, unit: 'g' }] }] },
      ],
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect((await nutri.post(`/clients/${eva.id}/meal-plans/${planId}/publish`)).status).toBe(201);
    day = (await eva.portal.get('/portal/checklist')).body;
  });
  afterAll(async () => {
    await app?.close();
  });

  it('trae las metas del plan, los intercambios de cada comida y el grupo de cada alimento', () => {
    expect(day.plan).toMatchObject({ energyKcal: 1800, proteinG: 90, carbsG: null, fatG: null });
    expect(breakfast().checkedItems).toEqual([]);
    expect(breakfast().exchangeTotals).toBeTruthy();
    const [eggLine, riceLine] = breakfast().options[0]!.items;
    expect(eggLine!.foodGroup).toBeTruthy();
    expect(riceLine!.foodGroup).toBeTruthy();

    const n = dayNutrition(day);
    expect(n.available).toBe(true);
    expect(n.goal.energyKcal).toBe(1800);
    expect(n.goalSource).toBe('plan');
    // Sin meta de carbohidratos: la suma del plan del día.
    expect(n.goal.carbsG).toBeGreaterThan(0);
    expect(n.eaten.energyKcal).toBe(0);
  });

  it('marcar alimentos suma sus calorías; al marcar todos, la comida queda cumplida', async () => {
    const [eggLine, riceLine, coffee] = breakfast().options[0]!.items;
    await toggle(breakfast().id, eggLine!.id, true);
    expect(breakfast().entry).toBeNull();
    expect(breakfast().checkedItems).toEqual([eggLine!.id]);
    expect(dayNutrition(day).eaten.energyKcal).toBeCloseTo(eggLine!.energyKcal!, 1);
    expect(day.summary.mealsDone).toBe(0);

    await toggle(breakfast().id, riceLine!.id, true);
    expect(dayNutrition(day).eaten.energyKcal).toBeCloseTo(eggLine!.energyKcal! + riceLine!.energyKcal!, 1);

    await toggle(breakfast().id, coffee!.id, true);
    expect(breakfast().entry).toMatchObject({ status: 'done', optionId: breakfast().options[0]!.id });
    expect(breakfast().checkedItems).toEqual([]);
    expect(day.summary.mealsDone).toBe(1);
    expect(await foodRows()).toBe(0);
    expect(dayNutrition(day).eaten.energyKcal).toBeCloseTo(breakfast().options[0]!.totals.energyKcal, 1);
  });

  it('desmarcar un alimento de una comida cumplida la deja pendiente con los demás marcados', async () => {
    const [eggLine, riceLine, coffee] = breakfast().options[0]!.items;
    await toggle(breakfast().id, riceLine!.id, false);
    expect(breakfast().entry).toBeNull();
    expect([...breakfast().checkedItems].sort()).toEqual([eggLine!.id, coffee!.id].sort());
    expect(day.summary.mealsDone).toBe(0);
    expect(await foodRows()).toBe(2);
  });

  it('marcar un alimento de otra opción deja solo esa opción', async () => {
    const other = breakfast().options[1]!.items[0]!;
    await toggle(breakfast().id, other.id, true);
    // La opción 2 tiene un solo alimento: queda cumplida con esa opción.
    expect(breakfast().entry).toMatchObject({ status: 'done', optionId: breakfast().options[1]!.id });
    expect(await foodRows()).toBe(0);
  });

  it('el check de toda la comida y «Deshacer» limpian los checks por alimento', async () => {
    const lunchItem = lunch().options[0]!.items[0]!;
    const [eggLine] = breakfast().options[0]!.items;
    await toggle(breakfast().id, eggLine!.id, true);
    expect(breakfast().checkedItems).toEqual([eggLine!.id]);

    let res = await eva.portal.post('/portal/checklist/marks', { date: today, itemType: 'meal', refId: breakfast().id, optionId: breakfast().options[0]!.id });
    day = res.body;
    expect(breakfast().entry?.status).toBe('done');
    expect(await foodRows()).toBe(0);

    res = await eva.portal.post('/portal/checklist/unmark', { date: today, itemType: 'meal', refId: breakfast().id });
    day = res.body;
    expect(breakfast().entry).toBeNull();
    expect(breakfast().checkedItems).toEqual([]);

    // Una opción de un solo alimento: el check del alimento cumple la comida.
    await toggle(lunch().id, lunchItem.id, true);
    expect(lunch().entry?.status).toBe('done');
    await toggle(lunch().id, lunchItem.id, false);
    expect(lunch().entry).toBeNull();
    expect(lunch().checkedItems).toEqual([]);
  });

  it('rechaza alimentos que no son de esa comida y días que no se pueden marcar', async () => {
    const lunchItem = lunch().options[0]!.items[0]!;
    let res = await eva.portal.post('/portal/checklist/foods', { date: today, mealId: breakfast().id, itemId: lunchItem.id, checked: true });
    expect(res.status).toBe(404);
    res = await eva.portal.post('/portal/checklist/foods', { date: addDaysIso(today, -5), mealId: lunch().id, itemId: lunchItem.id, checked: true });
    expect(res.status).toBe(400);
    res = await nutri.post('/portal/checklist/foods', { date: today, mealId: lunch().id, itemId: lunchItem.id, checked: true });
    expect(res.status).toBe(403);
  });

  it('el cliente baja su plan vigente y su rutina para el PDF; el equipo no entra a esas rutas', async () => {
    const plan = await eva.portal.get('/portal/meal-plan');
    expect(plan.status, JSON.stringify(plan.body)).toBe(200);
    expect(plan.body.plan).toMatchObject({ title: 'Plan con alimentos', status: 'active', energyKcal: 1800 });
    expect(plan.body.plan.meals.map((m: { name: string }) => m.name)).toEqual(['Desayuno', 'Almuerzo']);
    expect(plan.body.supplements).toEqual([]);

    const routine = await eva.portal.get('/portal/training/routine');
    expect(routine.status).toBe(200);
    expect(routine.body).toEqual({ routine: null });

    expect((await nutri.get('/portal/meal-plan')).status).toBe(403);
    expect((await nutri.get('/portal/training/routine')).status).toBe(403);
  });

  it('los medicamentos y suplementos sin días o que no tocan ese día salen aparte, sin check (D163)', async () => {
    const noted = await nutri.post(`/clients/${eva.id}/medications`, { kind: 'supplement', name: 'Vitamina D', dose: '500 UI', frequency: 'Una vez al día' });
    expect(noted.status, JSON.stringify(noted.body)).toBe(201);
    const daily = await nutri.post(`/clients/${eva.id}/medications`, { kind: 'supplement', name: 'Omega 3', daysOfWeek: 127 });
    expect(daily.status, JSON.stringify(daily.body)).toBe(201);
    const res = await eva.portal.get('/portal/checklist');
    expect(res.body.supplements.map((x: { name: string }) => x.name)).toEqual(['Omega 3']);
    expect(res.body.otherMedications).toEqual([
      { id: noted.body.id, kind: 'supplement', name: 'Vitamina D', dose: '500 UI', frequency: 'Una vez al día', timingNote: null, daysOfWeek: null },
    ]);
  });
});
