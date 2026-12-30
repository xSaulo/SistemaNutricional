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

test.describe('Campos de los ejercicios (D162)', () => {
  test('el entrenador elige con casillas qué campos usa y lo que ya tenía no se pierde', async ({ page }) => {
    await login(page, DEMO.trainer, /\/app/);
    // Empieza con los de siempre.
    expect((await api(page, 'PUT', '/training/editor-settings', { exerciseFields: ['sets', 'reps', 'restSeconds', 'blockLabel', 'load', 'tempo', 'notes'] })).status).toBe(200);
    const found = await api<{ items: { id: string }[] }>(page, 'GET', '/exercises?q=sentadilla&limit=1');
    const name = uniq('Campos');
    const tpl = await api<{ id: string }>(page, 'POST', '/routine-templates', { name });
    expect(tpl.status).toBe(201);
    const saved = await api(page, 'PUT', `/routine-templates/${tpl.body.id}`, {
      name,
      sessions: [{ name: 'Pierna', exercises: [{ exerciseId: found.body.items[0]!.id, sets: 4, reps: '10', tempo: '3-1-1' }] }],
    });
    expect(saved.status).toBe(200);

    await page.goto('/app/rutinas');
    await page.getByRole('button', { name: new RegExp(name) }).click();
    await page.getByRole('button', { name: 'Editar' }).click();
    const panel = page.getByRole('button', { name: /Campos de los ejercicios/ });
    await expect(panel).toContainText('Series · Reps · Desc. · Bloque · Carga · Tempo · Indicaciones');
    await panel.click();
    const box = page.locator('#exercise-fields');
    await box.getByText('Tempo', { exact: true }).click();
    await box.getByText('Esfuerzo (RPE o RIR)').click();
    await box.getByText('Tiempo', { exact: true }).click();
    await expect(page.getByRole('status').getByText('Guardado')).toBeVisible();
    await expect(panel).toContainText('Esfuerzo');
    await expectNoHorizontalOverflow(page);

    // La tarjeta ya pide esfuerzo; el tempo que tenía queda a mano, aparte.
    const card = page.locator('article').filter({ hasText: 'Sentadilla' }).first();
    await card.getByRole('button', { name: 'Más detalles' }).click();
    await expect(card.getByLabel('Esfuerzo')).toBeVisible();
    await expect(card.getByRole('group', { name: 'Campos ocultos con datos' }).getByLabel('Tempo')).toHaveValue('3-1-1');
    await card.getByLabel('Esfuerzo').fill('RPE 8');
    await page.getByRole('button', { name: 'Guardar' }).first().click();
    await expect(page.getByText('Cambios guardados')).toBeVisible();

    // Al volver a entrar se mantiene, y en la vista solo sale lo que tiene valor.
    const after = await api<{ exerciseFields: string[] }>(page, 'GET', '/training/editor-settings');
    expect(after.body.exerciseFields).toEqual(['sets', 'reps', 'restSeconds', 'blockLabel', 'load', 'effort', 'duration', 'notes']);
    const view = await api<{ sessions: { exercises: { effort: string; tempo: string }[] }[] }>(page, 'GET', `/routine-templates/${tpl.body.id}`);
    expect(view.body.sessions[0]!.exercises[0]).toMatchObject({ effort: 'RPE 8', tempo: '3-1-1' });

    await box.getByRole('button', { name: 'Volver a los de siempre' }).click();
    await expect(panel).toContainText('Series · Reps · Desc. · Bloque · Carga · Tempo · Indicaciones');
    await api(page, 'POST', `/routine-templates/${tpl.body.id}/archive`);
  });
});

test.describe('El entrenador crea rutinas (D174)', () => {
  test('crea la rutina de su cliente desde Entrenamientos, la arma y la publica', async ({ page }) => {
    await login(page, DEMO.owner, /\/app/);
    const members = await api<{ id: string; role: { key: string | null } }[]>(page, 'GET', '/members');
    const trainer = members.body.find((m) => m.role.key === 'trainer')!;
    const lastName = uniq('Crea');
    const created = await api<{ id: string }>(page, 'POST', '/clients', { firstName: 'Bruno', lastName });
    expect(created.status).toBe(201);
    expect((await api(page, 'POST', `/clients/${created.body.id}/care-team`, { membershipId: trainer.id })).status).toBeLessThan(300);
    await page.context().clearCookies();

    await login(page, DEMO.trainer, /\/app/);
    await expect(page.getByRole('button', { name: 'Nueva rutina' })).toBeVisible();
    await page.goto('/app/entrenamientos');
    await page.getByRole('searchbox', { name: 'Buscar clientes' }).fill(lastName);
    await page.getByRole('button', { name: `Crear rutina para Bruno ${lastName}` }).click();
    const sheet = page.getByRole('dialog', { name: 'Nueva rutina' });
    await expect(sheet.getByRole('group', { name: /Cliente/ })).toContainText(`Bruno ${lastName}`);
    await sheet.getByLabel('Nombre (opcional)').fill('Fuerza 3 días');
    await expectNoHorizontalOverflow(page);
    await sheet.getByRole('button', { name: 'Crear y armar' }).click();

    // Sigue directo en el editor de la ficha.
    await expect(page).toHaveURL(/seccion=entrenamiento&editar=/);
    await expect(page.getByRole('heading', { name: 'Fuerza 3 días' })).toBeVisible();
    await page.getByLabel('Buscar ejercicio').fill('sentadilla');
    await page.getByRole('button', { name: /^Agregar Sentadilla/ }).first().click();
    await page.getByRole('button', { name: 'Guardar' }).first().click();
    await expect(page.getByText('Cambios guardados')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.getByRole('button', { name: 'Cerrar' }).first().click();
    await expect(page).not.toHaveURL(/editar=/);
    await page.getByRole('button', { name: 'Publicar' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Publicar' }).click();
    await expect(page.getByText('Rutina publicada')).toBeVisible();

    await page.goto('/app/entrenamientos');
    await page.getByRole('searchbox', { name: 'Buscar clientes' }).fill(lastName);
    const row = page.getByRole('region', { name: 'Entrenamiento de los clientes' }).getByRole('listitem').filter({ hasText: `Bruno ${lastName}` });
    await expect(row).toContainText('Fuerza 3 días');
  });

  test('crea una rutina base y la encuentra en «Mías»', async ({ page }) => {
    await login(page, DEMO.trainer, /\/app/);
    await page.goto('/app/entrenamientos');
    await page.getByRole('button', { name: 'Nueva rutina' }).click();
    const sheet = page.getByRole('dialog', { name: 'Nueva rutina' });
    await sheet.getByText('Rutina base', { exact: true }).click();
    await expect(sheet.getByRole('group', { name: /Cliente/ })).toHaveCount(0);
    const name = uniq('Base');
    await sheet.getByLabel('Nombre (opcional)').fill(name);
    await sheet.getByRole('button', { name: 'Crear y armar' }).click();

    await expect(page).toHaveURL(/\/app\/rutinas$/);
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await page.getByRole('button', { name: 'Cerrar' }).first().click();
    await page.getByRole('radiogroup', { name: 'Qué ver' }).getByRole('radio', { name: 'Mías' }).click();
    await expect(page.getByRole('button', { name: new RegExp(name) })).toBeVisible();
    await expectNoHorizontalOverflow(page);

    const list = await api<{ id: string; name: string }[]>(page, 'GET', '/routine-templates');
    await api(page, 'POST', `/routine-templates/${list.body.find((t) => t.name === name)!.id}/archive`);
  });
});
