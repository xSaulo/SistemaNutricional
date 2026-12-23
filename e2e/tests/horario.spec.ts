import { expect, test } from '@playwright/test';
import { api, DEMO, expectNoHorizontalOverflow, login } from './helpers';

/** Horario de atención por profesional (D146): días y horas, almuerzo y duración de cada cita. */
test.describe('Horario de atención', () => {
  test('la nutricionista pone de 8 a 5 con almuerzo y citas de 1 hora, y el portal ofrece esos espacios', async ({ page, browser }) => {
    await login(page, DEMO.nutritionist, /\/app/);
    const options = await api<{ ownMembershipId: string }>(page, 'GET', '/appointments/options');
    const nutriId = options.body.ownMembershipId;
    // Empieza de cero en cada corrida.
    expect((await api(page, 'PUT', `/appointments/availability/${nutriId}`, { windows: [], appointmentMinutes: null, lunch: null })).status).toBe(200);

    await page.goto('/app/agenda/horario');
    await expect(page.getByText('Elegí cuánto dura cada cita y guardá')).toBeVisible();
    await page.getByLabel('Lunes', { exact: true }).check();
    await expect(page.getByLabel('Entrada del lunes')).toHaveValue('08:00');
    await expect(page.getByLabel('Salida del lunes')).toHaveValue('17:00');
    await page.getByRole('button', { name: '1 h', exact: true }).click();
    await page.getByLabel('Tomo un tiempo de almuerzo').check();
    await expect(page.getByLabel('Inicio del almuerzo')).toHaveValue('12:00');
    await page.getByRole('button', { name: /de martes a viernes/ }).click();
    await expect(page.getByLabel('Entrada del viernes')).toHaveValue('08:00');

    // La vista previa: 8 citas al día, una detrás de otra, y el almuerzo en su lugar.
    const preview = page.locator('ol').filter({ hasText: 'Almuerzo' });
    await expect(preview.getByText(/^8:00\s?a\.\s?m\. a 9:00\s?a\.\s?m\.$/)).toBeVisible();
    await expect(preview.getByText(/^12:00\s?p\.\s?m\. a 1:00\s?p\.\s?m\.$/)).toBeVisible();
    await expect(preview.locator('li')).toHaveCount(9);
    await expect(page.getByText('40 citas a la semana, de 1 h cada una.')).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await page.getByRole('button', { name: 'Guardar horario' }).click();
    await expect(page.getByText('Listo, el horario quedó guardado.')).toBeVisible();
    const saved = await api<{ appointmentMinutes: number; lunch: unknown; windows: unknown[] }>(page, 'GET', `/appointments/availability/${nutriId}`);
    expect(saved.body).toMatchObject({ appointmentMinutes: 60, lunch: { startTime: '12:00', endTime: '13:00' } });
    expect(saved.body.windows).toHaveLength(5);

    // Carlos (el cliente de la demo) lo atiende la nutricionista: ve citas de una hora, nunca a las 12.
    const client = await browser.newContext();
    const portal = await client.newPage();
    await login(portal, DEMO.client, /\/portal/);
    await portal.goto('/portal/citas');
    await portal.getByRole('button', { name: 'Pedir una cita' }).first().click();
    await portal.getByLabel('Con quién').selectOption({ label: 'Laura Mora' });
    await expect(portal.getByText('Cada cita dura 60 minutos.')).toBeVisible();
    const times = await portal.getByRole('button', { pressed: false }).filter({ hasText: /m\.$/ }).allTextContents();
    expect(times.length).toBeGreaterThan(0);
    for (const t of times) expect(t).toMatch(/:00\s?[ap]\.\s?m\.$/);
    expect(times.some((t) => /^12:00/.test(t))).toBe(false);
    await expectNoHorizontalOverflow(portal);
    await client.close();
  });
});
