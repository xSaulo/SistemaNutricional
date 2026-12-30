import { expect, test } from '@playwright/test';
import { DEMO, expectNoHorizontalOverflow, login } from './helpers';

test.describe('Agenda por semana', () => {
  test('en la computadora la semana sale en columnas y tocar un día vuelve a la vista por día', async ({ page, isMobile }) => {
    test.skip(isMobile, 'La vista por semana es solo para la computadora.');
    await login(page, DEMO.nutritionist, /\/app/);
    await page.goto('/app/agenda');
    await page.getByRole('button', { name: 'Semana', exact: true }).click();
    const week = page.getByRole('region', { name: 'Semana' });
    await expect(week).toBeVisible();
    await expect(week.getByRole('button', { name: /hoy, .*Ver el día$/ })).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await week.getByRole('button', { name: /hoy, .*Ver el día$/ }).click();
    await expect(page.getByRole('button', { name: 'Día', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('group', { name: 'Días de la semana' })).toBeVisible();
  });
});
