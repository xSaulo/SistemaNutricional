import { expect, test } from '@playwright/test';
import { api, DEMO, expectNoHorizontalOverflow, login, uniq } from './helpers';

interface Food {
  id: string;
  name: string;
  portions: Array<{ id: string; name: string; isDefault: boolean }>;
}

test.describe('Plan alimenticio', () => {
  test('el plan vigente se ve por tiempos sin «1 ×» ni alimentos repetidos y se edita con «Editar versión»', async ({ page }) => {
    await login(page, DEMO.owner, /\/app/);
    const created = await api<{ id: string }>(page, 'POST', '/clients', { firstName: 'Plan', lastName: uniq('Versiones') });
    expect(created.status).toBe(201);
    const clientId = created.body.id;

    const foods = await api<{ items: Food[] }>(page, 'GET', '/foods?q=arroz&limit=20');
    const food = foods.body.items.find((f) => f.portions.length > 0)!;
    const portion = food.portions.find((p) => p.isDefault) ?? food.portions[0]!;
    const plan = await api<{ id: string }>(page, 'POST', `/clients/${clientId}/meal-plans`, { fromId: null });
    expect(plan.status).toBe(201);
    const line = { foodId: food.id, portionId: portion.id, quantity: 1, unit: 'portion' };
    const saved = await api(page, 'PUT', `/clients/${clientId}/meal-plans/${plan.body.id}`, {
      title: 'Plan de prueba',
      planType: 'menu',
      meals: [
        { mealType: 'lunch', name: 'Almuerzo', scheduledTime: '12:30', daysOfWeek: 127, options: [{ label: 'Opción 1', items: [line, line] }] },
        { mealType: 'dinner', name: 'Cena', scheduledTime: '19:00', daysOfWeek: 127, options: [{ label: 'Opción 1', items: [{ description: 'Ensalada verde al gusto' }] }] },
      ],
    });
    expect(saved.status).toBe(200);
    expect((await api(page, 'POST', `/clients/${clientId}/meal-plans/${plan.body.id}/publish`)).status).toBe(201);

    await page.goto(`/app/clientes/${clientId}?seccion=plan`);
    const lunch = page.locator('section', { has: page.getByRole('heading', { name: 'Almuerzo' }) }).last();
    await expect(lunch).toBeVisible();
    // Las dos líneas iguales se ven como una sola, con la cantidad sumada y sin «1 ×».
    await expect(lunch.getByText(food.name, { exact: true })).toHaveCount(1);
    await expect(lunch.getByText(/×/)).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Resumen del día' })).toBeVisible();
    await expectNoHorizontalOverflow(page);

    // «Editar versión» arma la versión siguiente y la publica desde el editor.
    await page.getByRole('button', { name: 'Editar versión' }).click();
    await expect(page.getByText('Editando la versión 1')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.getByRole('button', { name: 'Publicar' }).click();
    const ask = page.getByRole('alertdialog', { name: '¿Publicar esta versión?' });
    await expect(ask.getByText('El cliente la ve desde hoy y la versión 1 pasa al historial.')).toBeVisible();
    await ask.getByRole('button', { name: 'Publicar' }).click();
    await expect(page.getByText(/Versión 2 publicada/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Versión 2 · Vigente/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Versión 1 · Archivado/ })).toBeVisible();

    // «Guardar como plantilla» pide el nombre en una ventana propia, con el nombre del plan de entrada.
    await page.getByRole('button', { name: 'Guardar como plantilla' }).click();
    const naming = page.getByRole('alertdialog', { name: 'Guardar como plantilla' });
    const field = naming.getByLabel('Nombre de la plantilla');
    await expect(field).toHaveValue('Plan de prueba');
    await expect(field).toBeFocused();
    const templateName = uniq('Plantilla');
    await field.fill(templateName);
    await naming.getByRole('button', { name: 'Guardar plantilla' }).click();
    await expect(naming).toHaveCount(0);
    await expect(page.getByText(`Se guardó la plantilla «${templateName}».`)).toBeVisible();

    // La hoja para imprimir trae el plan completo.
    await page.goto(`/imprimir/clientes/${clientId}/planes/${plan.body.id}`);
    await expect(page.getByRole('heading', { name: 'Plan de prueba' })).toBeVisible();
    await expect(page.getByText('Ensalada verde al gusto')).toBeVisible();
  });
});
