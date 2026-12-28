import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization } from './helpers';

type FoodDto = { id: string; name: string; isPlatform: boolean; portions: { id: string; name: string; grams: number }[]; allergenCodes: string[] };

describe('Alimentos y planes alimenticios', () => {
  let app: INestApplication;
  let owner: Browser;
  let nutri: Browser;
  let assistant: Browser;
  let other: Browser;
  let clientId: string;
  let ownerClientId: string;
  let rice: FoodDto;
  let egg: FoodDto;
  let ownFood: FoodDto;
  let otherFood: FoodDto;
  let planId: string;

  beforeAll(async () => {
    app = await createTestApp();
    const slug = uniq('nut');
    owner = await newOrganization(app, slug);
    nutri = (await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`)).b;
    assistant = (await inviteAndAccept(app, owner, slug, 'assistant', `asist-${slug}@prueba.test`)).b;
    const c = await nutri.post('/clients', { firstName: 'Ana', lastName: 'Mora', sex: 'female', birthDate: '1992-03-01' });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    clientId = c.body.id;
    ownerClientId = (await owner.post('/clients', { firstName: 'Luis', lastName: 'Vega', primaryMembershipId: null })).body.id;
    other = await newOrganization(app, uniq('nut-otra'));
    const cond = await nutri.post(`/clients/${clientId}/conditions`, { kind: 'food_allergy', name: 'Alergia al huevo', code: 'egg', severity: 'moderate' });
    expect(cond.status, JSON.stringify(cond.body)).toBe(201);
  });
  afterAll(async () => {
    await app?.close();
  });

  // ---------------------------------------------------------------------------
  // Alimentos
  // ---------------------------------------------------------------------------

  it('busca en la base de la plataforma sin importar tildes ni mayúsculas', async () => {
    const res = await nutri.get('/foods?q=ARROZ');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    rice = res.body.items.find((f: FoodDto) => f.name === 'Arroz blanco cocido');
    expect(rice).toMatchObject({ isPlatform: true, groupCode: 'starch', kcal100g: 130 });
    expect(rice.portions.map((p) => p.name)).toContain('1 taza');

    const pina = await nutri.get('/foods?q=pina');
    expect(pina.body.items.map((f: FoodDto) => f.name)).toContain('Piña');

    egg = (await nutri.get('/foods?q=huevo')).body.items[0];
    expect(egg.allergenCodes).toEqual(['egg']);

    const fruits = await nutri.get('/foods?group=fruit&limit=3');
    expect(fruits.body.items).toHaveLength(3);
    expect(fruits.body.nextCursor).toBeTruthy();
    const next = await nutri.get(`/foods?group=fruit&limit=3&cursor=${fruits.body.nextCursor}`);
    expect(next.body.items[0].name > fruits.body.items[2].name).toBe(true);
  });

  it('trae varios alimentos por id, incluso archivados', async () => {
    const res = await nutri.get(`/foods?ids=${rice.id},${egg.id}&includeInactive=1`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.items.map((f: FoodDto) => f.name).sort()).toEqual(['Arroz blanco cocido', 'Huevo entero']);
    expect(res.body.nextCursor).toBeNull();
    expect((await nutri.get('/foods?ids=no-es-un-id')).status).toBe(400);
  });

  it('los comodines del buscador se toman como texto', async () => {
    const res = await nutri.get(`/foods?q=${encodeURIComponent('%')}`);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(0);
  });

  it('crea alimentos propios, que otra organización no ve', async () => {
    const res = await nutri.post('/foods', {
      name: 'Gallo pinto casero',
      groupCode: 'starch',
      kcal100g: '150,5',
      protein100g: 6,
      carbs100g: 25,
      fat100g: 3,
      allergenCodes: ['soy'],
      portions: [
        { name: '1 taza', grams: 170, isDefault: true },
        { name: '1/2 taza', grams: 85, isDefault: true },
      ],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    ownFood = res.body;
    expect(ownFood).toMatchObject({ isPlatform: false, kcal100g: 150.5, allergenCodes: ['soy'] });
    expect(res.body.portions.filter((p: { isDefault: boolean }) => p.isDefault)).toHaveLength(1);

    const own = await nutri.get('/foods?scope=own');
    expect(own.body.items.map((f: FoodDto) => f.id)).toEqual([ownFood.id]);

    expect((await other.get(`/foods/${ownFood.id}`)).status).toBe(404);
    expect((await other.get('/foods?q=gallo')).body.items).toHaveLength(0);
    otherFood = (await other.post('/foods', { name: 'Alimento de la otra', kcal100g: 100 })).body;
  });

  it('la lista mezcla la base y los propios en orden alfabético, sin repetir ni saltarse ninguno', async () => {
    const seen: FoodDto[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 30; i++) {
      const res = await nutri.get(`/foods?limit=7${cursor ? `&cursor=${cursor}` : ''}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      seen.push(...res.body.items);
      cursor = res.body.nextCursor;
      if (!cursor) break;
    }
    expect(cursor).toBeNull();
    const ids = seen.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(ownFood.id);
    expect(ids).not.toContain(otherFood.id);
    // 40 de USDA y 70 de INCIENSA.
    expect(seen.filter((f) => f.isPlatform)).toHaveLength(110);
    // "Ñame" o "Ávena" no se van al final: el orden es sin tildes.
    const plain = seen.map((f) =>
      f.name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase(),
    );
    expect(plain).toEqual([...plain].sort());
  });

  it('los alimentos de la plataforma no se editan y el asistente no entra', async () => {
    const res = await nutri.patch(`/foods/${rice.id}`, { kcal100g: 1 });
    expect(res.status).toBe(403);
    expect((await assistant.get('/foods')).status).toBe(403);
    expect((await nutri.patch(`/foods/${otherFood.id}`, { name: 'x' })).status).toBe(404);
  });

  it('cada organización ajusta el valor de sus intercambios', async () => {
    const res = await owner.put('/food-groups/starch', { exchangeKcal: 70 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ code: 'starch', exchangeKcal: 70, exchangeProteinG: 3, isPlatform: false });
    const otherGroups = (await other.get('/food-groups')).body;
    expect(otherGroups.find((g: { code: string }) => g.code === 'starch')).toMatchObject({ exchangeKcal: 80, isPlatform: true });
    expect((await nutri.put('/food-groups/volar', { exchangeKcal: 1 })).status).toBe(404);
    // Volvemos al valor de referencia para las cuentas de abajo.
    await owner.put('/food-groups/starch', { exchangeKcal: 80 });
  });

  // ---------------------------------------------------------------------------
  // Planes
  // ---------------------------------------------------------------------------

  const cup = () => rice.portions.find((p) => p.name === '1 taza')!;

  it('crea un borrador, calcula cada línea y avisa de la alergia', async () => {
    const created = await nutri.post(`/clients/${clientId}/meal-plans`, {});
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({ status: 'draft', version: 1, title: 'Plan alimenticio', meals: [] });
    planId = created.body.id;

    const res = await nutri.put(`/clients/${clientId}/meal-plans/${planId}`, {
      title: 'Plan de enero',
      planType: 'mixed',
      energyKcal: 1800,
      proteinG: 110,
      waterGoalMl: 2000,
      notes: 'Tomar agua entre comidas.',
      meals: [
        {
          mealType: 'breakfast',
          name: 'Desayuno',
          scheduledTime: '07:00',
          exchanges: { starch: 2, protein: 1, fruit: 0 },
          options: [
            {
              label: 'Opción 1',
              items: [
                { foodId: rice.id, unit: 'portion', portionId: cup().id, quantity: 1 },
                { foodId: egg.id, unit: 'g', quantity: 100 },
                { description: 'Café sin azúcar' },
              ],
            },
            { label: 'Opción 2', items: [{ foodId: ownFood.id, unit: 'g', quantity: 200 }] },
          ],
        },
        { mealType: 'lunch', name: 'Almuerzo', daysOfWeek: 31, exchanges: { vegetable: 2 }, options: [] },
      ],
      supplements: [{ name: 'Vitamina D', dose: '1000 UI', timingNote: 'con el desayuno', scheduledTime: '07:00' }],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const plan = res.body;
    expect(plan.title).toBe('Plan de enero');
    const [breakfast, lunch] = plan.meals;
    expect(breakfast.exchanges).toEqual({ starch: 2, protein: 1 });
    expect(breakfast.exchangeTotals).toEqual({ energyKcal: 235, proteinG: 13, carbsG: 30, fatG: 7 });
    const [riceLine, eggLine, coffee] = breakfast.options[0].items;
    expect(riceLine).toMatchObject({ grams: 158, energyKcal: 205.4, proteinG: 4.3, portionName: '1 taza', foodName: 'Arroz blanco cocido' });
    expect(eggLine).toMatchObject({ grams: 100, energyKcal: 143, unit: 'g' });
    expect(coffee).toMatchObject({ foodId: null, description: 'Café sin azúcar', energyKcal: null });
    expect(breakfast.options[0].totals.energyKcal).toBe(348.4);
    expect(lunch).toMatchObject({ daysOfWeek: 31, options: [], scheduledTime: null });
    expect(plan.estimates).toEqual({
      exchanges: { energyKcal: 285, proteinG: 17, carbsG: 40, fatG: 7 },
      firstOptions: { energyKcal: 348.4, proteinG: 16.9, carbsG: 45.3, fatG: 10 },
    });
    // Los suplementos pasan a «Medicamentos y suplementos» y van en el checklist (D156).
    expect(plan.supplements).toEqual([]);
    const meds = await nutri.get(`/clients/${clientId}/medications`);
    expect(meds.body).toEqual([
      expect.objectContaining({ kind: 'supplement', name: 'Vitamina D', dose: '1000 UI', timingNote: 'con el desayuno', scheduledTime: '07:00', daysOfWeek: 127, isActive: true }),
    ]);
    expect(plan.warnings).toEqual([{ allergen: 'egg', foodName: 'Huevo entero', mealName: 'Desayuno', optionLabel: 'Opción 1' }]);
  });

  it('rechaza alimentos ajenos y medidas de otro alimento', async () => {
    const res = await nutri.put(`/clients/${clientId}/meal-plans/${planId}`, {
      title: 'Plan',
      meals: [
        {
          mealType: 'lunch',
          name: 'Almuerzo',
          options: [
            {
              label: 'A',
              items: [
                { foodId: otherFood.id, unit: 'g', quantity: 10 },
                { foodId: egg.id, unit: 'portion', portionId: cup().id, quantity: 1 },
              ],
            },
          ],
        },
      ],
    });
    expect(res.status).toBe(400);
    expect(res.body.error.fields).toEqual({
      'meals.0.options.0.items.0.foodId': 'Ese alimento no existe.',
      'meals.0.options.0.items.1.portionId': 'Esa medida no es de este alimento.',
    });
    // El borrador quedó como estaba.
    expect((await nutri.get(`/clients/${clientId}/meal-plans/${planId}`)).body.meals).toHaveLength(2);
  });

  it('una medida que usa un plan no se quita del alimento', async () => {
    const withPortion = await nutri.put(`/clients/${clientId}/meal-plans/${planId}`, {
      ...(await nutri.get(`/clients/${clientId}/meal-plans/${planId}`)).body,
      validFrom: null,
      validTo: null,
      meals: [
        {
          mealType: 'breakfast',
          name: 'Desayuno',
          scheduledTime: '07:00',
          exchanges: { starch: 2, protein: 1 },
          options: [
            {
              label: 'Opción 1',
              items: [
                { foodId: rice.id, unit: 'portion', portionId: cup().id, quantity: 1 },
                { foodId: egg.id, unit: 'g', quantity: 100 },
              ],
            },
            { label: 'Opción 2', items: [{ foodId: ownFood.id, unit: 'portion', portionId: ownFood.portions[0]!.id, quantity: 1 }] },
          ],
        },
      ],
      supplements: [{ name: 'Vitamina D', dose: '1000 UI' }],
    });
    expect(withPortion.status, JSON.stringify(withPortion.body)).toBe(200);
    const used = ownFood.portions[0]!;
    const res = await nutri.patch(`/foods/${ownFood.id}`, { portions: [{ name: 'Plato', grams: 250 }] });
    expect(res.status).toBe(409);
    const ok = await nutri.patch(`/foods/${ownFood.id}`, { portions: [{ id: used.id, name: used.name, grams: 175 }] });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.portions).toEqual([expect.objectContaining({ id: used.id, grams: 175 })]);
    // El plan guardó la copia de los gramos y no cambió.
    const plan = (await nutri.get(`/clients/${clientId}/meal-plans/${planId}`)).body;
    expect(plan.meals[0].options[1].items[0].grams).toBe(170);
  });

  it('el asistente no ve planes, otra organización tampoco y nadie entra a clientes ajenos', async () => {
    expect((await assistant.get(`/clients/${clientId}/meal-plans`)).status).toBe(403);
    expect((await other.get(`/clients/${clientId}/meal-plans/${planId}`)).status).toBe(404);
    expect((await nutri.get(`/clients/${ownerClientId}/meal-plans`)).status).toBe(404);
    // El plan existe, pero no es de ese cliente.
    expect((await owner.get(`/clients/${ownerClientId}/meal-plans/${planId}`)).status).toBe(404);
  });

  it('al publicar queda vigente y ya no se edita', async () => {
    const res = await nutri.post(`/clients/${clientId}/meal-plans/${planId}/publish`);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.status).toBe('active');
    expect(res.body.validFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(res.body.publishedAt).toBeTruthy();
    const edit = await nutri.put(`/clients/${clientId}/meal-plans/${planId}`, { title: 'x' });
    expect(edit.status).toBe(409);
    expect((await nutri.post(`/clients/${clientId}/meal-plans/${planId}/publish`)).status).toBe(409);
  });

  it('una versión nueva copia el plan y al publicarla archiva la anterior', async () => {
    const v2 = await nutri.post(`/clients/${clientId}/meal-plans`, { fromId: planId });
    expect(v2.status, JSON.stringify(v2.body)).toBe(201);
    expect(v2.body).toMatchObject({ status: 'draft', version: 2, basedOnPlanId: planId, title: 'Plan de enero', validFrom: null });
    expect(v2.body.meals[0].options[0].items).toHaveLength(2);
    expect(v2.body.supplements).toHaveLength(0);
    // Copiar la versión no repite el suplemento que ya está anotado.
    expect((await nutri.get(`/clients/${clientId}/medications`)).body).toHaveLength(1);
    expect(v2.body.warnings).toHaveLength(1);

    const pub = await nutri.post(`/clients/${clientId}/meal-plans/${v2.body.id}/publish`);
    expect(pub.status).toBe(201);
    const list = (await nutri.get(`/clients/${clientId}/meal-plans`)).body;
    expect(list.map((p: { version: number; status: string }) => [p.version, p.status])).toEqual([
      [2, 'active'],
      [1, 'archived'],
    ]);
    expect(list[1].validTo).toBeTruthy();
    expect(list[1].validTo >= list[1].validFrom).toBe(true);

    // Archivar el vigente deja al cliente sin plan.
    const arch = await nutri.post(`/clients/${clientId}/meal-plans/${v2.body.id}/archive`);
    expect(arch.body.status).toBe('archived');
  });

  it('las plantillas se guardan, se usan para un cliente y se archivan', async () => {
    const tpl = await nutri.post(`/clients/${clientId}/meal-plans/${planId}/save-as-template`, { title: 'Base 1800 kcal' });
    expect(tpl.status, JSON.stringify(tpl.body)).toBe(201);
    expect(tpl.body).toMatchObject({ isTemplate: true, clientId: null, status: 'draft', title: 'Base 1800 kcal', warnings: [] });

    const edited = await nutri.put(`/meal-plan-templates/${tpl.body.id}`, {
      title: 'Base 1800 kcal',
      energyKcal: 1800,
      meals: [{ mealType: 'dinner', name: 'Cena', options: [] }],
    });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect(edited.body.meals).toHaveLength(1);

    const fromTpl = await nutri.post(`/clients/${clientId}/meal-plans`, { fromId: tpl.body.id, title: 'Plan de febrero' });
    expect(fromTpl.body).toMatchObject({ version: 3, title: 'Plan de febrero', basedOnPlanId: tpl.body.id, energyKcal: 1800 });
    expect(fromTpl.body.meals.map((m: { name: string }) => m.name)).toEqual(['Cena']);

    // Un plan de otro cliente no sirve como origen; una plantilla sí.
    const ownerPlan = await owner.post(`/clients/${ownerClientId}/meal-plans`, { fromId: planId });
    expect(ownerPlan.status).toBe(400);

    const list = (await nutri.get('/meal-plan-templates')).body;
    expect(list.map((t: { title: string }) => t.title)).toContain('Base 1800 kcal');
    await nutri.post(`/meal-plan-templates/${tpl.body.id}/archive`);
    expect((await nutri.get('/meal-plan-templates')).body).toHaveLength(0);
    expect((await nutri.get('/meal-plan-templates?archived=1')).body).toHaveLength(1);
    expect((await nutri.put(`/meal-plan-templates/${tpl.body.id}`, { title: 'x' })).status).toBe(409);
    expect((await other.get(`/meal-plan-templates/${tpl.body.id}`)).status).toBe(404);
    // Un plan de cliente no se lee como plantilla.
    expect((await nutri.get(`/meal-plan-templates/${planId}`)).status).toBe(404);
  });

  it('no se publica un plan vacío', async () => {
    const empty = await nutri.post(`/clients/${clientId}/meal-plans`, {});
    const res = await nutri.post(`/clients/${clientId}/meal-plans/${empty.body.id}/publish`);
    expect(res.status).toBe(400);
    expect(res.body.error.fields).toHaveProperty('meals');
  });
});
