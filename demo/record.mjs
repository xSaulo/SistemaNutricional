// Graba lo que la API real responde mientras se recorre cada pantalla con cada rol.
// El resultado (demo/fixtures/*.json) es lo que la demo sin servidor devuelve.
// Uso: PW_CHROMIUM_PATH=/tmp/chromium node demo/record.mjs [rol...]
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'http://demo.localhost:5173';
const OUT = path.resolve('demo/fixtures');
fs.mkdirSync(OUT, { recursive: true });
const PASSWORD = 'Demo12345!';

const ROLES = {
  owner: 'duena@demo.test',
  nutritionist: 'nutri@demo.test',
  trainer: 'entrenador@demo.test',
  client: 'cliente@demo.test',
};

const TABS = ['resumen', 'expediente', 'consultas', 'mediciones', 'cumplimiento', 'cuestionario', 'avance', 'recordatorios', 'citas', 'plan', 'entrenamiento', 'documentos', 'mensajes', 'fotos', 'ia', 'consentimientos', 'privacidad'];
const TEAM_PAGES = ['/app', '/app/clientes', '/app/clientes/nuevo', '/app/mensajes', '/app/plantillas', '/app/alimentos', '/app/rutinas', '/app/ejercicios', '/app/cuestionarios', '/app/reportes', '/app/agenda', '/app/agenda/horario', '/app/guias', '/app/solicitudes', '/app/interesados', '/app/equipo', '/app/avisos', '/app/cuenta', '/app/configuracion', '/app/configuracion/marca', '/app/configuracion/roles', '/app/configuracion/campos', '/app/configuracion/consentimientos', '/app/configuracion/servicios', '/app/configuracion/sitio', '/app/configuracion/seguridad'];
const PORTAL_PAGES = ['/portal', '/portal/entrenamiento', '/portal/cuestionario', '/portal/avance', '/portal/mensajes', '/portal/fotos', '/portal/citas', '/portal/guias', '/portal/datos', '/portal/avisos', '/portal/cuenta', '/portal/mas'];

// Botones que no se tocan al explorar (cierran sesión o mandan algo).
const SKIP = /cerrar sesi|salir|eliminar|borrar|archivar|descartar|enviar|publicar|guardar|confirmar|cancelar cita|imprimir|cambiar de perfil/i;

async function record(role, viewport, explore) {
  const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM_PATH, args: ['--no-sandbox'] });
  const context = await browser.newContext({ baseURL: BASE, locale: 'es-CR', timezoneId: 'America/Costa_Rica', viewport });
  const login = await context.request.post('/api/auth/login', { data: { email: ROLES[role], password: PASSWORD } });
  if (!login.ok()) throw new Error(`${role}: login ${login.status()} ${await login.text()}`);
  const file = path.join(OUT, `${role}.json`);
  const store = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const page = await context.newPage();
  // Nada se escribe en la base mientras se graba.
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    if (req.method() === 'GET' || req.url().includes('/api/auth/refresh')) return route.continue();
    if (req.url().includes('/api/auth/logout')) return route.fulfill({ status: 204 });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  page.on('response', async (res) => {
    const req = res.request();
    const url = new URL(res.url());
    if (!url.pathname.startsWith('/api/') || req.method() !== 'GET') return;
    const key = `GET ${url.pathname.slice(4)}${url.search}`;
    try {
      const type = res.headers()['content-type'] ?? '';
      const buf = await res.body();
      store[key] = type.includes('json') ? { s: res.status(), j: buf.length ? JSON.parse(buf.toString('utf8')) : null } : { s: res.status(), t: type, b64: buf.toString('base64') };
    } catch {}
  });

  const visit = async (p) => {
    try {
      await page.goto(p, { waitUntil: 'networkidle', timeout: 20000 });
    } catch {}
    await page.waitForTimeout(400);
    fs.writeFileSync(file, JSON.stringify(store));
  };

  const exploreHere = async (limit = 30) => {
    const start = page.url();
    const seen = new Set();
    for (let i = 0; i < limit; i++) {
      const handles = await page.$$('main button:visible, main [role=tab]:visible, dialog button:visible, main summary:visible').catch(() => []);
      let clicked = false;
      for (const h of handles) {
        const label = ((await h.innerText().catch(() => '')) || (await h.getAttribute('aria-label').catch(() => '')) || '').trim().slice(0, 60);
        const type = await h.getAttribute('type').catch(() => null);
        const sig = `${label}|${type}`;
        if (!label || seen.has(sig) || SKIP.test(label)) continue;
        if (type === 'submit') continue;
        seen.add(sig);
        await h.click({ timeout: 1500 }).catch(() => {});
        await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
        await page.waitForTimeout(250);
        clicked = true;
        break;
      }
      if (!clicked) break;
      if (page.url() !== start) await visit(start);
    }
    await page.keyboard.press('Escape').catch(() => {});
  };

  if (role === 'client') {
    for (const p of PORTAL_PAGES) {
      await visit(p);
      if (explore) await exploreHere(p === '/portal/citas' ? 50 : 25);
    }
    const guides = await page.$$eval('a[href^="/portal/guias/"]', (as) => as.map((a) => a.getAttribute('href')));
    await visit('/portal/guias');
    for (const g of await page.$$eval('a[href^="/portal/guias/"]', (as) => [...new Set(as.map((a) => a.getAttribute('href')))])) await visit(g);
    void guides;
  } else {
    for (const p of TEAM_PAGES) {
      await visit(p);
      if (explore) await exploreHere(p === '/app/agenda' ? 40 : 20);
    }
    await visit('/app/clientes');
    const clients = await page.$$eval('a[href^="/app/clientes/"]', (as) => [...new Set(as.map((a) => a.getAttribute('href')).filter((h) => /\/app\/clientes\/[0-9a-f-]{36}$/.test(h)))]);
    for (const [n, c] of clients.entries()) {
      for (const t of TABS) {
        await visit(`${c}?seccion=${t}`);
        if (explore && n < 3) await exploreHere(15);
      }
      for (const href of await page.$$eval('a[href^="/imprimir/"]', (as) => as.map((a) => a.getAttribute('href')))) await visit(href);
    }
    await visit('/app/guias');
    for (const g of await page.$$eval('a[href^="/app/guias/"]', (as) => [...new Set(as.map((a) => a.getAttribute('href')).filter((h) => !h.endsWith('/nueva')))])) await visit(g);
    await visit('/app/plantillas');
    for (const href of await page.$$eval('a[href^="/imprimir/"]', (as) => as.map((a) => a.getAttribute('href')))) await visit(href);
  }
  await visit('/');
  fs.writeFileSync(file, JSON.stringify(store));
  console.log(role, viewport.width, Object.keys(store).length, 'respuestas');
  await browser.close();
}

const roles = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(ROLES);
await Promise.all(
  roles.map(async (r) => {
    await record(r, { width: 1280, height: 860 }, true);
    await record(r, { width: 390, height: 844 }, true);
  }),
);
