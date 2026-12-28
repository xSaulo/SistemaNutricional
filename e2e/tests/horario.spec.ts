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

    // La agenda deja tocar cualquier día de la semana y muestra sus espacios libres.
    const crDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Costa_Rica' }).format(new Date());
    const dow = (new Date(`${crDay}T12:00:00Z`).getUTCDay() + 6) % 7; // 0 = lunes
    await page.goto('/app/agenda');
    if (dow >= 4) await page.getByRole('button', { name: 'Semana siguiente' }).click();
    // Un día hábil que no es hoy: el siguiente de esta semana o el lunes de la próxima.
    const target = dow >= 4 ? 0 : dow + 1;
    const tiles = page.getByRole('group', { name: 'Días de la semana' }).getByRole('button');
    await tiles.nth(target).click();
    await expect(tiles.nth(target)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('8 espacios libres')).toBeVisible();
    await expect(page.getByText(/Almuerzo, 12:00/)).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.getByRole('button', { name: /^Agendar a las 9:00/ }).click();
    // La hoja de «Nueva cita» abre con el día y la hora del espacio.
    const sheet = page.getByRole('dialog', { name: 'Nueva cita' });
    await expect(sheet.getByRole('button', { name: 'Paso 2: Cuándo, listo' })).toBeVisible();
    await sheet.getByRole('button', { name: /^Paso 2: Cuándo/ }).click();
    await expect(sheet.locator('#appt-time')).toHaveValue('09:00');

    // Carlos (el cliente de la demo) lo atiende la nutricionista: ve citas de una hora, nunca a las 12.
    const client = await browser.newContext();
    const portal = await client.newPage();
    await login(portal, DEMO.client, /\/portal/);
    await portal.goto('/portal/citas');
    await portal.getByRole('button', { name: 'Pedir una cita' }).first().click();
    // Paso 1: con quién, el día en el calendario y la hora.
    await portal.getByRole('button', { name: /Laura Mora/ }).click();
    await expect(portal.getByText('Citas de 60 min').first()).toBeVisible();
    const freeDays = portal.getByRole('group', { name: /^Días de/ }).getByRole('button', { name: /espacios? libres?/ });
    await expect(freeDays.first()).toBeVisible();
    await expectNoHorizontalOverflow(portal);
    const hours = portal.getByRole('group', { name: 'Horas libres' }).getByRole('button');
    await expect(hours.first()).toBeVisible();
    const times = await hours.allTextContents();
    for (const t of times) expect(t).toMatch(/:00\s?[ap]\.\s?m\.$/);
    expect(times.some((t) => /^12:00/.test(t))).toBe(false);
    await hours.first().click();
    await portal.getByRole('button', { name: 'Siguiente', exact: true }).click();
    // Paso 2: el resumen antes de enviar.
    await expect(portal.getByText('(60 min)')).toBeVisible();
    await portal.locator('label').filter({ hasText: /^En línea$/ }).click();
    await expect(portal.getByRole('radio', { name: 'En línea' })).toBeChecked();
    await expectNoHorizontalOverflow(portal);
    await portal.getByRole('button', { name: 'Pedir la cita' }).click();
    await expect(portal.getByText('Listo, pediste la cita.')).toBeVisible();
    // Se retira para que la siguiente corrida empiece igual.
    const mine = await api<{ upcoming: { id: string; status: string }[] }>(portal, 'GET', '/portal/appointments');
    for (const a of mine.body.upcoming.filter((x) => x.status === 'requested')) {
      expect((await api(portal, 'POST', `/portal/appointments/${a.id}/cancel`, {})).status).toBe(201);
    }
    await expectNoHorizontalOverflow(portal);
    await client.close();
  });
});
