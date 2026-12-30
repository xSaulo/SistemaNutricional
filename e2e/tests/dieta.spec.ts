import { expect, test } from '@playwright/test';
import { api, DEMO, DEMO_PASSWORD, expectNoHorizontalOverflow, login, uniq } from './helpers';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface Food {
  id: string;
  name: string;
  kcal100g: number | null;
}

/** Inicio con accesos y «Dieta» con calorías y check por alimento (D163). */
test.describe('Portal: inicio y dieta', () => {
  test('el cliente marca alimentos uno por uno, las calorías suman y la comida queda cumplida', async ({ page, browser }) => {
    await login(page, DEMO.client, /\/portal/);
    const me = await api<{ client: { id: string } | null }>(page, 'GET', '/auth/me');
    const clientId = me.body.client!.id;

    // La nutricionista le publica un plan con dos alimentos en una comida.
    const team = await browser.newContext();
    const nutri = await team.newPage();
    await nutri.goto('/ingresar');
    await nutri.getByLabel('Correo').fill(DEMO.nutritionist);
    await nutri.getByLabel('Contraseña').fill(DEMO_PASSWORD);
    await nutri.getByRole('button', { name: 'Ingresar' }).click();
    await expect(nutri).toHaveURL(/\/app/);
    const pick = async (q: string) => (await api<{ items: Food[] }>(nutri, 'GET', `/foods?q=${q}&limit=20`)).body.items.find((f) => (f.kcal100g ?? 0) > 0)!;
    const rice = await pick('arroz');
    const egg = await pick('huevo');
    const meal = uniq('Merienda');
    const plan = await api<{ id: string }>(nutri, 'POST', `/clients/${clientId}/meal-plans`, { fromId: null });
    expect(plan.status).toBe(201);
    const saved = await api(nutri, 'PUT', `/clients/${clientId}/meal-plans/${plan.body.id}`, {
      title: 'Plan de prueba de dieta',
      planType: 'menu',
      energyKcal: 1800,
      meals: [
        {
          mealType: 'afternoon_snack',
          name: meal,
          scheduledTime: '15:00',
          daysOfWeek: 127,
          options: [{ label: 'Opción 1', items: [{ foodId: rice.id, quantity: 100, unit: 'g' }, { foodId: egg.id, quantity: 50, unit: 'g' }] }],
        },
      ],
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect((await api(nutri, 'POST', `/clients/${clientId}/meal-plans/${plan.body.id}/publish`)).status).toBe(201);
    await team.close();

    // Inicio: resumen de hoy y accesos directos; abajo, las cuatro principales.
    await page.goto('/portal');
    await expect(page.getByRole('heading', { name: 'Todo lo tuyo' })).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Secciones' });
    for (const name of ['Inicio', 'Dieta', 'Entrenamiento', 'Mensajes']) await expect(nav.getByRole('link', { name })).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await nav.getByRole('link', { name: 'Dieta' }).click();
    await expect(page).toHaveURL(/\/portal\/dieta/);
    const hero = page.getByRole('region', { name: 'Resumen del día' });
    await expect(hero.getByText(/\/\s*1\D?800/)).toBeVisible();
    await expect(page.getByRole('list', { name: 'Días de la semana' })).toBeVisible();

    const card = page.getByRole('article', { name: meal });
    const riceCheck = card.getByRole('checkbox', { name: new RegExp(`^Marcar ${esc(rice.name)}`) });
    await riceCheck.click();
    await expect(card.getByRole('checkbox', { name: new RegExp(`^Desmarcar ${esc(rice.name)}`) })).toHaveAttribute('aria-checked', 'true');
    await expect(card.getByText('1 de 2')).toBeVisible();
    await expect(card.getByRole('checkbox', { name: `Marcar todo ${meal}` })).toHaveAttribute('aria-checked', 'false');

    // Con el segundo alimento la comida queda cumplida.
    await card.getByRole('checkbox', { name: new RegExp(`^Marcar ${esc(egg.name)}`) }).click();
    await expect(card.getByRole('checkbox', { name: `Desmarcar ${meal}` })).toHaveAttribute('aria-checked', 'true');
    await expect(card.getByText('2 de 2')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    // Ya cumplida, se pliega a una línea y se vuelve a abrir con «Ver».
    const fold = card.getByRole('button', { name: /^Comiste/ });
    await expect(fold).toBeVisible();
    await fold.click();
    await expect(card.getByText('2 de 2')).toBeVisible();

    // El check general la deja otra vez pendiente, con los alimentos sin marcar.
    await card.getByRole('checkbox', { name: `Desmarcar ${meal}` }).click();
    await expect(card.getByText('0 de 2')).toBeVisible();

    // Días anteriores desde la semana.
    await page.getByRole('button', { name: 'Semana anterior' }).click();
    await expect(page.getByRole('button', { name: 'Volver a hoy' })).toBeVisible();
  });
});
