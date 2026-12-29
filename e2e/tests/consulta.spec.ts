import { expect, type Locator, test } from '@playwright/test';
import { api, DEMO, expectNoHorizontalOverflow, login, uniq } from './helpers';

/** Abre los pasos del arranque si están plegados (en el celular empiezan así). */
async function openSteps(board: Locator) {
  const toggle = board.getByRole('button', { name: /pasos$/ });
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
}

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

    // La cita vigente sale arriba en la ficha y como «Consulta de hoy» en el tablero del arranque (D161).
    await page.goto(`/app/clientes/${clientId}`);
    const current = page.getByRole('region', { name: 'Cita vigente' });
    await expect(current.getByRole('button', { name: 'Iniciar consulta' })).toBeVisible();
    const board = page.getByRole('region', { name: 'Arranque del plan' });
    await openSteps(board);
    await expect(board.getByRole('region', { name: 'Por hacer' }).getByRole('article', { name: 'Consulta de hoy' })).toBeVisible();
    await expectNoHorizontalOverflow(page);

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
    // En el tablero pasa a «En curso».
    await page.goto(`/app/clientes/${clientId}`);
    await expect(page.getByRole('region', { name: 'Cita vigente' })).toHaveCount(0);
    const board2 = page.getByRole('region', { name: 'Arranque del plan' });
    await openSteps(board2);
    await expect(board2.getByRole('region', { name: 'En curso' }).getByRole('article', { name: 'Consulta en curso' })).toBeVisible();

    await page.goto(`/app/clientes/${clientId}?seccion=citas`);
    await expect(page.getByRole('button', { name: 'Continuar consulta' })).toBeVisible();
    await expect(page.getByText('Atendida').first()).toBeVisible();

    // Finalizar pregunta en una ventana propia, no en la del navegador (D159): Esc cancela.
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

    // Y en el tablero, a «Listo».
    await page.goto(`/app/clientes/${clientId}`);
    const board3 = page.getByRole('region', { name: 'Arranque del plan' });
    await openSteps(board3);
    await expect(board3.getByRole('region', { name: 'Listo' }).getByRole('article', { name: 'Consulta de hoy' })).toBeVisible();
  });
});
