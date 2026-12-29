import { expect, test } from '@playwright/test';
import { api, DEMO, expectNoHorizontalOverflow, login, uniq } from './helpers';

test.describe('Perfil de entrenador (D158)', () => {
  test('ve en su inicio a quién le falta rutina y le asigna una', async ({ page }) => {
    // La dueña crea al cliente y lo pone en manos del entrenador.
    await login(page, DEMO.owner, /\/app/);
    const members = await api<{ id: string; role: { key: string | null } }[]>(page, 'GET', '/members');
    const trainer = members.body.find((m) => m.role.key === 'trainer')!;
    const lastName = uniq('Rutina');
    const created = await api<{ id: string }>(page, 'POST', '/clients', { firstName: 'Aaron', lastName });
    expect(created.status).toBe(201);
    expect((await api(page, 'POST', `/clients/${created.body.id}/care-team`, { membershipId: trainer.id })).status).toBeLessThan(300);
    await page.context().clearCookies();

    await login(page, DEMO.trainer, /\/app/);
    await expect(page.getByRole('heading', { name: 'Hola, Diego' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Asignar entrenamiento' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sin rutina' })).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await page.goto('/app/entrenamientos');
    await page.getByRole('searchbox', { name: 'Buscar clientes' }).fill(lastName);
    await page.getByRole('button', { name: `Asignar rutina a Aaron ${lastName}` }).click();
    const sheet = page.getByRole('dialog', { name: 'Asignar entrenamiento' });
    await expect(sheet.getByText('1 elegido')).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Asignar', exact: true })).toBeDisabled();
    await sheet.getByRole('group', { name: 'Rutina' }).getByText('Fuerza cuerpo completo').click();
    await expect(sheet.getByRole('list', { name: 'Sesiones de la rutina' })).toContainText('Lunes y viernes');
    await expectNoHorizontalOverflow(page);
    await sheet.getByRole('button', { name: 'Asignar', exact: true }).click();
    await expect(page.getByRole('status').getByText('Entrenamiento asignado')).toBeVisible();
    await expect(sheet).toHaveCount(0);

    // Queda vigente: la lista lo muestra y la siguiente vez avisa que se reemplaza.
    await expect(page.getByRole('region', { name: 'Entrenamiento de los clientes' }).getByText('Fuerza cuerpo completo')).toBeVisible();
    await page.getByRole('button', { name: `Cambiar la rutina de Aaron ${lastName}` }).click();
    await expect(sheet.getByText(/ya tiene una rutina/)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('link', { name: new RegExp(lastName) }).click();
    await expect(page).toHaveURL(/seccion=entrenamiento/);
    await expect(page.getByRole('heading', { name: /Fuerza cuerpo completo/ })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});
