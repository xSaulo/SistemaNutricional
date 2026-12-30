import { expect, test } from '@playwright/test';
import { api, DEMO, expectNoHorizontalOverflow, login, uniq } from './helpers';

test.describe('Panel del equipo', () => {
  test('la dueña entra, ve el inicio y la lista de clientes sin salirse de la pantalla', async ({ page }) => {
    await login(page, DEMO.owner, /\/app/);
    await expectNoHorizontalOverflow(page);
    await page.goto('/app/clientes');
    await expect(page.getByText('Carlos Rojas').first()).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test('la ficha no muestra «Apoyo IA» con la IA apagada y un consentimiento no se registra dos veces', async ({ page }) => {
    await login(page, DEMO.owner, /\/app/);

    // Un texto de consentimiento publicado y un cliente nuevo, para empezar de cero en cada corrida.
    const doc = await api<{ id: string }>(page, 'POST', '/consent-documents', {
      kind: 'sensitive_data',
      title: 'Datos de salud',
      bodyMd: 'Autorizo el tratamiento de mis datos de salud para mi atención nutricional.',
      effectiveFrom: '2025-01-01',
    });
    expect(doc.status).toBe(201);
    const docId = doc.body.id;
    expect((await api(page, 'POST', `/consent-documents/${docId}/publish`)).status).toBe(201);
    const created = await api<{ id: string }>(page, 'POST', '/clients', { firstName: 'Prueba', lastName: uniq('Navegador') });
    expect(created.status).toBe(201);
    const clientId = created.body.id;

    await page.goto(`/app/clientes/${clientId}`);
    await expect(page.getByRole('heading', { name: /Prueba/ }).first()).toBeVisible();
    // AI_PROVIDER=off es lo de fábrica: sin IA no hay pestaña.
    await expect(page.getByText('Apoyo IA', { exact: true })).toHaveCount(0);
    await expectNoHorizontalOverflow(page);

    await page.goto(`/app/clientes/${clientId}?seccion=consentimientos`);
    const row = page.locator('li').filter({ hasText: 'Datos de salud (datos sensibles)' });
    await row.getByRole('button', { name: 'Registrar' }).click();
    await row.getByRole('button', { name: 'Autoriza', exact: true }).click();
    await expect(row.getByText('Autorizado', { exact: true })).toBeVisible();

    // Abrir de nuevo: lo ya registrado no se puede repetir; lo contrario sí.
    await row.getByRole('button', { name: 'Registrar' }).click();
    await expect(row.getByRole('button', { name: 'Autoriza', exact: true })).toBeDisabled();
    await expect(row.getByRole('button', { name: 'No autoriza', exact: true })).toBeEnabled();
    await expect(row.getByText('Ya está registrado que autoriza esta versión.')).toBeVisible();

    // Y la API tampoco lo acepta si llega igual (por ejemplo, con dos clics seguidos).
    const again = await api(page, 'POST', `/clients/${clientId}/consents`, { consentDocumentId: docId, granted: true, method: 'in_person' });
    expect(again.status).toBe(409);
  });

  test('los hábitos se llenan por pasos en la hoja, el error lleva a su paso y al guardar avisa', async ({ page }) => {
    await login(page, DEMO.owner, /\/app/);
    const created = await api<{ id: string }>(page, 'POST', '/clients', { firstName: 'Pasos', lastName: uniq('Hoja') });
    expect(created.status).toBe(201);
    await page.goto(`/app/clientes/${created.body.id}?seccion=expediente`);

    const card = page.locator('div.rounded-2xl', { has: page.getByRole('heading', { name: 'Objetivos y hábitos' }) });
    await card.getByRole('button', { name: 'Completar' }).click();
    const sheet = page.getByRole('dialog', { name: 'Objetivos y hábitos' });
    await expect(sheet.getByText('Paso 1 de 5')).toBeVisible();
    await sheet.getByText('Bajar grasa', { exact: true }).click();
    await expect(sheet.getByRole('button', { name: /Paso 1: Objetivos, listo/ })).toBeVisible();

    // Enter o «Siguiente» avanzan; un valor fuera de rango devuelve a su paso al guardar.
    await sheet.getByRole('button', { name: 'Siguiente' }).click();
    await sheet.getByLabel('Horas de sueño').fill('30');
    await sheet.getByRole('button', { name: 'Siguiente' }).click();
    await expect(sheet.getByText('Paso 3 de 5')).toBeVisible();
    await sheet.getByRole('button', { name: /Guardar/ }).first().click();
    await expect(sheet.getByText('Paso 2 de 5')).toBeVisible();
    await expect(sheet.getByRole('button', { name: /Paso 2: .*con errores/ })).toBeVisible();

    await sheet.getByLabel('Horas de sueño').fill('7.5');
    await sheet.getByRole('button', { name: /Guardar/ }).first().click();
    await expect(page.getByRole('status').getByText('Hábitos guardados')).toBeVisible();
    await expect(sheet).toHaveCount(0);
    await expect(card.getByText('Bajar grasa')).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test('al terminar los hábitos sigue condiciones y antecedentes; los medicamentos van con el plan', async ({ page }) => {
    await login(page, DEMO.owner, /\/app/);
    const created = await api<{ id: string }>(page, 'POST', '/clients', { firstName: 'Sigue', lastName: uniq('Cadena') });
    expect(created.status).toBe(201);
    await page.goto(`/app/clientes/${created.body.id}?seccion=expediente`);

    const card = page.locator('div.rounded-2xl', { has: page.getByRole('heading', { name: 'Objetivos y hábitos' }) });
    await card.getByRole('button', { name: 'Completar' }).click();
    const habits = page.getByRole('dialog', { name: 'Objetivos y hábitos' });
    await habits.getByText('Bajar grasa', { exact: true }).click();
    for (let i = 0; i < 4; i++) await habits.getByRole('button', { name: 'Siguiente' }).click();
    await expect(habits.getByText('Paso 5 de 5')).toBeVisible();
    await habits.getByRole('button', { name: 'Guardar y seguir' }).click();

    // Se abre de una la hoja de condiciones; se puede agregar varias seguidas.
    const conditions = page.getByRole('dialog', { name: 'Condiciones y antecedentes' });
    await expect(conditions).toBeVisible();
    await expect(habits).toHaveCount(0);
    await conditions.getByLabel('Nombre *').fill('Lactosa');
    await conditions.getByRole('button', { name: /agregar otra|^Otra$/ }).click();
    await expect(conditions.getByText('Una agregada')).toBeVisible();
    await expect(conditions.getByLabel('Nombre *')).toHaveValue('');
    await conditions.getByRole('button', { name: 'Terminar' }).click();
    await expect(conditions).toHaveCount(0);
    const list = page.locator('div.rounded-2xl', { has: page.getByRole('heading', { name: 'Condiciones y antecedentes' }) });
    await expect(list.getByText('Lactosa', { exact: true })).toBeVisible();

    // Medicamentos y suplementos ya no están en el expediente, sino junto al plan.
    await expect(page.getByRole('heading', { name: 'Medicamentos y suplementos' })).toHaveCount(0);
    await page.goto(`/app/clientes/${created.body.id}?seccion=plan`);
    await expect(page.getByRole('heading', { name: 'Medicamentos y suplementos' })).toBeVisible();

    // El suplemento lleva días y hora para el checklist; el editor del plan ya no tiene su propia lista (D156).
    const meds = page.locator('div.rounded-2xl', { has: page.getByRole('heading', { name: 'Medicamentos y suplementos' }) });
    await meds.getByRole('button', { name: 'Agregar' }).click();
    const med = page.getByRole('dialog', { name: 'Nuevo medicamento o suplemento' });
    await med.getByText('Suplemento', { exact: true }).click();
    await med.getByLabel('Nombre *').fill('Creatina');
    await med.getByText('Va en su checklist diario').click();
    await med.getByLabel('Cuándo tomarlo').fill('Después de almorzar');
    await med.getByRole('button', { name: 'Guardar' }).click();
    await expect(med).toHaveCount(0);
    await expect(meds.getByText('En el checklist')).toBeVisible();
    await expect(meds.getByText('Después de almorzar')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Suplementos', exact: true })).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
  });

  test('las secciones de la ficha van por categoría y se abren desde su menú', async ({ page, isMobile }) => {
    await login(page, DEMO.owner, /\/app/);
    const created = await api<{ id: string }>(page, 'POST', '/clients', { firstName: 'Menu', lastName: uniq('Secciones') });
    expect(created.status).toBe(201);
    await page.goto(`/app/clientes/${created.body.id}`);
    const nav = page.getByRole('navigation', { name: 'Secciones del expediente' });

    if (isMobile) {
      // En el celular, un botón con la sección actual abre la hoja con todas las categorías.
      await nav.getByRole('button', { name: /Secciones/ }).click();
      const sheet = page.getByRole('dialog', { name: /Secciones de Menu/ });
      await expect(sheet.getByRole('region', { name: 'Seguimiento' })).toBeVisible();
      await sheet.getByRole('region', { name: 'Plan y rutina' }).getByRole('button', { name: 'Plan alimenticio' }).click();
      await expect(sheet).toHaveCount(0);
      await expect(nav.getByRole('button', { name: /Plan y rutina.*Plan alimenticio/ })).toBeVisible();
    } else {
      // En la computadora, cada categoría despliega sus secciones y la activa dice cuál está abierta.
      await nav.getByRole('button', { name: /^Plan y rutina/ }).click();
      const menu = page.locator('#menu-plan');
      await expect(menu.getByRole('button', { name: /Entrenamiento/ })).toBeVisible();
      await menu.getByRole('button', { name: /Plan alimenticio/ }).click();
      await expect(menu).toHaveCount(0);
      await expect(nav.getByRole('button', { name: /^Plan y rutina.*Plan alimenticio/ })).toHaveAttribute('aria-expanded', 'false');
      // Esc cierra el menú sin cambiar de sección.
      await nav.getByRole('button', { name: /^Seguimiento/ }).click();
      await expect(page.locator('#menu-seguimiento')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('#menu-seguimiento')).toHaveCount(0);
    }
    await expect(page).toHaveURL(/seccion=plan/);
    await expectNoHorizontalOverflow(page);
  });

  test('los botones de volver llevan flecha, dicen «Volver» y regresan a donde dicen', async ({ page }) => {
    await login(page, DEMO.owner, /\/app/);
    await page.goto('/app/agenda/horario');
    await page.getByRole('link', { name: 'Volver a la agenda' }).click();
    await expect(page).toHaveURL(/\/app\/agenda$/);

    const created = await api<{ id: string }>(page, 'POST', '/clients', { firstName: 'Volver', lastName: uniq('Flecha') });
    expect(created.status).toBe(201);
    await page.goto(`/app/clientes/${created.body.id}`);
    const back = page.getByRole('link', { name: 'Volver a Clientes' });
    await expect(back).toHaveText('Volver');
    await back.click();
    await expect(page).toHaveURL(/\/app\/clientes$/);
  });
});
