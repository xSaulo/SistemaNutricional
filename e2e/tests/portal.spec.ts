import { expect, test } from '@playwright/test';
import { DEMO, expectNoHorizontalOverflow, login } from './helpers';

test.describe('Portal del cliente', () => {
  test('el cliente entra a su portal y lo recorre sin salirse de la pantalla', async ({ page }) => {
    await login(page, DEMO.client, /\/portal/);
    await expectNoHorizontalOverflow(page);
    for (const path of ['/portal/dieta', '/portal/avance', '/portal/guias', '/portal/citas']) {
      await page.goto(path);
      await expect(page.locator('main').first()).toBeVisible();
      await expectNoHorizontalOverflow(page);
    }
  });
});
