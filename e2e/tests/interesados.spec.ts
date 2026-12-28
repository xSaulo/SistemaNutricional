import { expect, test } from '@playwright/test';
import { api, DEMO, expectNoHorizontalOverflow, login, uniq } from './helpers';

/** Cerrar y agendar (D154): el interesado pasa a cliente con su primera cita en un solo paso. */
test.describe('Interesados', () => {
  test('la dueña cierra con un interesado: queda prospecto con su cita confirmada y sin acceso al portal', async ({ page }) => {
    await login(page, DEMO.owner, /\/app/);
    const options = await api<{ ownMembershipId: string }>(page, 'GET', '/appointments/options');
    const ownerId = options.body.ownMembershipId;
    // La dueña atiende todos los días de 8 a 6, con citas de una hora.
    const week = [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({ dayOfWeek, startTime: '08:00', endTime: '18:00' }));
    expect((await api(page, 'PUT', `/appointments/availability/${ownerId}`, { windows: week, appointmentMinutes: 60, lunch: null })).status).toBe(200);

    // Un interesado que llega por el sitio público (se publica si no lo está).
    const site = await api<{ isPublished: boolean; headline: string | null }>(page, 'GET', '/site');
    if (!site.body.isPublished) {
      const res = await api(page, 'PUT', '/site', { isPublished: true, headline: 'Nutrición con acompañamiento', sections: ['services', 'contact_form'] });
      expect(res.status).toBe(200);
    }
    const tag = uniq('cierre');
    const fullName = `Mariana ${tag.slice(-5)} Quesada Rojas`;
    const email = `${tag}@prueba.test`;
    expect((await api(page, 'POST', '/public/leads', { fullName, email, phone: `8${String(Date.now()).slice(-7)}`, message: 'Quiero empezar en enero.', consentContact: true })).status).toBe(202);

    await page.goto('/app/interesados');
    const row = page.getByRole('listitem').filter({ hasText: fullName });
    await row.getByRole('button', { name: 'Cerrar y agendar' }).click();

    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('heading', { name: 'Cerrar y agendar' })).toBeVisible();
    await expect(sheet.getByLabel('Correo')).toHaveValue(email);
    await sheet.getByRole('button', { name: 'Siguiente', exact: true }).click();

    // Su cita: con quién, el día con espacios y la hora.
    await expect(sheet.getByText('Con quién')).toBeVisible();
    await sheet.getByRole('group', { name: 'Horas libres' }).getByRole('button').first().click();
    await expectNoHorizontalOverflow(page);
    await sheet.getByRole('button', { name: 'Siguiente', exact: true }).click();

    await expect(sheet.getByText('Pasa a cliente como prospecto hasta su primera consulta')).toBeVisible();
    await sheet.getByRole('button', { name: 'Cerrar y agendar' }).click();

    await expect(page.getByText(/ya es cliente!/)).toBeVisible();
    await expect(page).toHaveURL(/\/app\/clientes\/[0-9a-f-]{36}/);
    const clientId = page.url().match(/clientes\/([0-9a-f-]{36})/)![1]!;

    const client = await api<{ status: string; hasPortalAccess: boolean; email: string }>(page, 'GET', `/clients/${clientId}`);
    expect(client.body).toMatchObject({ status: 'prospect', hasPortalAccess: false, email });
    const appts = await api<{ upcoming: { status: string; membershipId: string; id: string }[] }>(page, 'GET', `/clients/${clientId}/appointments`);
    expect(appts.body.upcoming).toHaveLength(1);
    expect(appts.body.upcoming[0]).toMatchObject({ status: 'confirmed', membershipId: ownerId });

    // En Interesados ya aparece entre los clientes.
    await page.goto('/app/interesados');
    await page.getByRole('radio', { name: 'Clientes', exact: true }).click();
    await expect(page.getByRole('link', { name: fullName })).toBeVisible();

    // Se cancela la cita y se archiva el cliente para no llenar la agenda ni la lista en cada corrida.
    expect((await api(page, 'POST', `/appointments/${appts.body.upcoming[0]!.id}/status`, { action: 'cancel', reason: 'Prueba' })).status).toBe(201);
    expect((await api(page, 'POST', `/clients/${clientId}/archive`)).status).toBeLessThan(300);
  });
});
