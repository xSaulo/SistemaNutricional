import { expect, test } from '@playwright/test';
import { api, DEMO, expectNoHorizontalOverflow, login, uniq } from './helpers';

/** Seguimiento del día (D160): el botón de la ficha lleva a lo que el cliente hizo cada día. */
test.describe('Seguimiento del día', () => {
  test('el botón de la ficha abre el día del cliente y deja ir a días anteriores', async ({ page }) => {
    await login(page, DEMO.nutritionist, /\/app/);
    const client = await api<{ id: string }>(page, 'POST', '/clients', { firstName: 'Sofía', lastName: uniq('Seguimiento') });
    expect(client.status, JSON.stringify(client.body)).toBe(201);

    await page.goto(`/app/clientes/${client.body.id}`);
    const button = page.getByRole('button', { name: /Seguimiento del día/ });
    await expect(button).toBeVisible();
    await expect(button).toContainText('0');
    await button.click();
    await expect(page).toHaveURL(/seccion=dia/);

    const hero = page.getByRole('region', { name: 'Resumen del día' });
    await expect(hero.getByText('Sofía no ha registrado nada hoy')).toBeVisible();
    await expect(page.getByText('Todavía no hay movimientos de Sofía hoy.')).toBeVisible();
    await expect(page.getByText('Fotos que envió')).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await page.getByRole('button', { name: 'Día anterior' }).click();
    await expect(hero.getByText('Sofía no ha registrado nada ayer')).toBeVisible();
    await expect(page.getByText('No hubo movimientos ese día.')).toBeVisible();

    // La dirección vieja de la sección sigue llevando aquí.
    await page.goto(`/app/clientes/${client.body.id}?seccion=cumplimiento`);
    await expect(page.getByRole('region', { name: 'Resumen del día' })).toBeVisible();
  });
});
