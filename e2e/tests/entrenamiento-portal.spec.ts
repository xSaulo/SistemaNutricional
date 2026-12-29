import { expect, test } from '@playwright/test';
import { api, DEMO, expectNoHorizontalOverflow, login, uniq } from './helpers';

/** Entrenamiento del portal (D164): sesiones con check por ejercicio y lo entrenado en los últimos días. */
test.describe('Portal: entrenamiento de la semana', () => {
  test('el cliente marca cada ejercicio y la sesión queda hecha hoy', async ({ page, browser }) => {
    await login(page, DEMO.client, /\/portal/);
    const me = await api<{ client: { id: string } | null }>(page, 'GET', '/auth/me');
    const clientId = me.body.client!.id;

    // La dueña le publica una rutina con una sesión todos los días y una libre.
    const team = await browser.newContext();
    const owner = await team.newPage();
    // Con la sesión de esta corrida: el ingreso tiene un tope por minuto.
    await login(owner, DEMO.owner, /\/app/);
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
    await expect(page.getByRole('heading', { name: 'Pierna diaria' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Cardio libre' })).toBeVisible();
    await expect(page.getByText('20 kg').first()).toBeVisible();
    await expectNoHorizontalOverflow(page);

    // Marcar el único ejercicio deja la sesión completada hoy y sale en «Lo que entrenaste».
    const card = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Pierna diaria' }) });
    await card.getByRole('checkbox', { name: /^Marcar (?!Pierna)/ }).click();
    await expect(card.getByText('Completada hoy')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Cambiar series y cargas' })).toBeVisible();
    const recent = page.getByRole('region', { name: 'Lo que entrenaste' });
    await expect(recent.getByText('Hoy')).toBeVisible();
    await expect(recent.getByText('Pierna diaria')).toBeVisible();

    // Desmarcarlo borra lo de hoy.
    await card.getByRole('checkbox', { name: /^Desmarcar (?!Pierna)/ }).click();
    await expect(card.getByText('Sin empezar hoy')).toBeVisible();
  });
});
