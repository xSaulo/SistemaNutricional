import { expect, test } from '@playwright/test';
import { api, DEMO, expectNoHorizontalOverflow, login, uniq } from './helpers';

/** Consulta desde la cita (D157): iniciarla, seguirla, finalizarla y ver su registro. */
test.describe('Consulta desde la cita', () => {
  test('la nutricionista inicia la consulta desde la cita de hoy y la finaliza con su registro', async ({ page }) => {
    await login(page, DEMO.nutritionist, /\/app/);
    const options = await api<{ ownMembershipId: string }>(page, 'GET', '/appointments/options');
    const nutriId = options.body.ownMembershipId;
    const client = await api<{ id: string }>(page, 'POST', '/clients', { firstName: 'Paula', lastName: uniq('Consulta'), status: 'prospect' });
    expect(client.status, JSON.stringify(client.body)).toBe(201);
    const clientId = client.body.id;

    // Las citas de hoy de corridas anteriores no estorban: se cancelan.
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Costa_Rica' }).format(new Date());
    const agenda = await api<{ appointments: Array<{ id: string; clientName: string; status: string }> }>(page, 'GET', `/appointments?from=${today}&to=${today}`);
    for (const a of agenda.body.appointments.filter((x) => x.clientName.startsWith('Paula Consulta') && x.status === 'confirmed')) {
      await api(page, 'POST', `/appointments/${a.id}/status`, { action: 'cancel' });
    }

    // Una cita que ya empezó (sin chocar con otras de la agenda).
    let appointmentId = '';
    for (let back = 5; back < 600 && !appointmentId; back += 17) {
      const startsAt = new Date(Math.floor((Date.now() - back * 60_000) / 60_000) * 60_000).toISOString();
      const res = await api<{ id: string }>(page, 'POST', '/appointments', { clientId, membershipId: nutriId, startsAt, durationMin: back + 15 });
      if (res.status === 201) appointmentId = res.body.id;
    }
    expect(appointmentId).not.toBe('');

    await page.goto(`/app/clientes/${clientId}?seccion=citas`);
    const item = page.locator('li').filter({ hasText: 'Ahora' });
    await expect(item).toHaveCount(1);
    await item.getByRole('button', { name: 'Iniciar consulta' }).click();

    // Abre la hoja con la cita: la primera es la consulta inicial.
    const sheet = page.getByRole('dialog', { name: 'Iniciar consulta' });
    await expect(sheet.getByText(/De la cita del .* Al guardarla, la cita queda atendida\./)).toBeVisible();
    await expect(sheet.getByRole('radio', { name: /Consulta inicial/ })).toBeChecked();
    await expectNoHorizontalOverflow(page);
    await sheet.getByRole('button', { name: /^Paso 2: La consulta/ }).click();
    await sheet.getByLabel('Motivo').fill('Primera consulta');
    await sheet.locator('[data-save]').first().click();
    await expect(page.getByText('Consulta iniciada')).toBeVisible();

    // La consulta sigue en curso: el aviso de la ficha y la cita dicen «Continuar».
    const bar = page.getByRole('region', { name: 'Consulta en curso' });
    await expect(bar).toBeVisible();
    await page.goto(`/app/clientes/${clientId}?seccion=citas`);
    await expect(page.getByRole('button', { name: 'Continuar consulta' })).toBeVisible();
    await expect(page.getByText('Atendida').first()).toBeVisible();

    // Finalizar pregunta en una ventana propia, no en la del navegador (D158): Esc cancela.
    page.on('dialog', (d) => {
      throw new Error(`Apareció una alerta del navegador: ${d.message()}`);
    });
    const finishButton = page.getByRole('region', { name: 'Consulta en curso' }).getByRole('button', { name: 'Finalizar consulta' });
    await finishButton.click();
    const ask = page.getByRole('alertdialog', { name: '¿Finalizar la consulta?' });
    await expect(ask.getByText('Al finalizarla queda su registro y ya no se puede editar.')).toBeVisible();
    await expect(ask.getByRole('button', { name: 'Finalizar consulta' })).toBeFocused();
    await expectNoHorizontalOverflow(page);
    await page.keyboard.press('Escape');
    await expect(ask).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Consulta en curso' })).toBeVisible();

    // Finalizar deja el registro con la bitácora.
    await finishButton.click();
    await ask.getByRole('button', { name: 'Finalizar consulta' }).click();
    await expect(page.getByText('Consulta finalizada')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Consulta en curso' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Ver consulta' }).click();
    const log = page.getByRole('list', { name: 'Bitácora de la consulta' });
    await expect(log.getByText('Inició la consulta')).toBeVisible();
    await expect(log.getByText('Finalizó la consulta')).toBeVisible();
    await expect(page.getByText(/^Finalizada el /)).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});
