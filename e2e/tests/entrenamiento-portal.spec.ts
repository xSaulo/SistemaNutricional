import { expect, test } from '@playwright/test';
import { api, DEMO, DEMO_PASSWORD, expectNoHorizontalOverflow, login, uniq } from './helpers';

/** «Mi rutina semanal» en el portal (D164): resumen, semana por día y registrar la sesión. */
test.describe('Portal: entrenamiento de la semana', () => {
  test('el cliente ve su semana con el estado de cada día y registra la sesión de hoy', async ({ page, browser }) => {
    await login(page, DEMO.client, /\/portal/);
    const me = await api<{ client: { id: string } | null }>(page, 'GET', '/auth/me');
    const clientId = me.body.client!.id;

    // La dueña le publica una rutina con una sesión todos los días y una libre.
    const team = await browser.newContext();
    const owner = await team.newPage();
    await owner.goto('/ingresar');
    await owner.getByLabel('Correo').fill(DEMO.owner);
    await owner.getByLabel('Contraseña').fill(DEMO_PASSWORD);
    await owner.getByRole('button', { name: 'Ingresar' }).click();
    await expect(owner).toHaveURL(/\/app/);
    const exercises = await api<{ items: Array<{ id: string }> }>(owner, 'GET', '/exercises?q=sentadilla&limit=5');
    const exerciseId = exercises.body.items[0]!.id;
    const name = uniq('Rutina semanal');
    const created = await api<{ id: string }>(owner, 'POST', `/clients/${clientId}/routines`, { name });
    expect(created.status).toBe(201);
    const saved = await api(owner, 'PUT', `/clients/${clientId}/routines/${created.body.id}`, {
      name,
      goal: 'Ganar fuerza',
      sessions: [
        { name: 'Pierna diaria', daysOfWeek: 127, focus: 'Pierna', exercises: [{ exerciseId, sets: 3, reps: '12', load: '20 kg', restSeconds: 60 }] },
        { name: 'Cardio libre', daysOfWeek: 0, exercises: [{ exerciseId, sets: 1, reps: '20 min' }] },
      ],
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect((await api(owner, 'POST', `/clients/${clientId}/routines/${created.body.id}/publish`)).status).toBeLessThan(300);
    await team.close();

    await page.goto('/portal/entrenamiento');
    const hero = page.getByRole('region', { name: 'Tu rutina' });
    await expect(hero.getByText(name)).toBeVisible();
    await expect(hero.getByText('7', { exact: true })).toBeVisible();
    await expect(page.getByText('Sesiones libres')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Hoy' })).toBeVisible();
    await expect(page.getByText('20 kg').first()).toBeVisible();
    await expectNoHorizontalOverflow(page);

    // Registrar la sesión de hoy la deja completada en la semana.
    const session = page.locator('div').filter({ has: page.getByText('Pierna diaria', { exact: true }) }).filter({ has: page.getByRole('button', { name: 'Registrar la sesión' }) }).last();
    await session.getByRole('button', { name: 'Registrar la sesión' }).click();
    await page.getByRole('button', { name: /^Guardar/ }).click();
    await expect(page.getByRole('button', { name: 'Cambiar registro' })).toBeVisible();
    await expect(page.getByRole('button', { name: /: Completado$/ })).toHaveCount(1);
  });
});
