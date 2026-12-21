import { expect, type Page } from '@playwright/test';

/** Contraseña de las cuentas de la organización demo (seed-demo.ts). */
export const DEMO_PASSWORD = 'Demo12345!';

export const DEMO = {
  owner: 'duena@demo.test',
  nutritionist: 'nutri@demo.test',
  client: 'cliente@demo.test',
} as const;

/** Ingresa por la pantalla de ingreso y espera llegar a `home`. */
export async function login(page: Page, email: string, home: RegExp): Promise<void> {
  await page.goto('/ingresar');
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await expect(page).toHaveURL(home);
}

/** La página no se desborda a lo ancho (nada que obligue a mover la pantalla de lado). */
export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'la página se sale de lado').toBeLessThanOrEqual(1);
}

export const uniq = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * Llama a la API desde la página, con la sesión de la persona que ingresó.
 * Va por el navegador porque solo él resuelve demo.localhost.
 */
export async function api<T = unknown>(page: Page, method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const res = await fetch(`/api${path}`, {
        method,
        credentials: 'same-origin',
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
    { method, path, body },
  );
}
