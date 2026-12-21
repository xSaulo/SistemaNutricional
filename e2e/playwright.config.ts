import { defineConfig, devices } from '@playwright/test';

/**
 * Pruebas de navegador. Corren contra la organización demo (pnpm db:seed:demo)
 * con la API y la web levantadas aquí mismo, o reusan las que ya estén corriendo.
 *
 * Donde Playwright no puede bajar su Chromium, PW_CHROMIUM_PATH apunta a otro.
 */
const chromium = process.env.PW_CHROMIUM_PATH;

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'report' }]] : 'list',
  outputDir: 'results',
  use: {
    baseURL: 'http://demo.localhost:5173',
    locale: 'es-CR',
    timezoneId: 'America/Costa_Rica',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...(chromium ? { launchOptions: { executablePath: chromium, args: ['--no-sandbox'] } } : {}),
  },
  projects: [
    { name: 'computadora', use: { ...devices['Desktop Chrome'] } },
    // Un teléfono de 390 px con Chromium (el de Playwright, no Safari).
    { name: 'celular', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: [
    {
      command: 'pnpm --filter @sn/api build && node dist/src/main.js',
      cwd: '../apps/api',
      url: 'http://localhost:3000/api/health',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: 'pnpm --filter @sn/web dev --strictPort',
      cwd: '../apps/web',
      url: 'http://localhost:5173',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
