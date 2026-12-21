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
});
