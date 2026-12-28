// Recorre la demo compilada (servida en :8090) tocando botones y lista lo que la app pidió y no estaba grabado.
// Uso: node demo/gaps.mjs <vista> <ancho> <ruta> [<ruta>...]
import { chromium } from '@playwright/test';
const [, , view, width, ...paths] = process.argv;
const SKIP = /cerrar sesi|salir|cambiar de vista|eliminar|borrar|archivar|descartar/i;
const b = await chromium.launch({ executablePath: '/tmp/chromium', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: Number(width), height: 860 }, locale: 'es-CR', timezoneId: 'America/Costa_Rica' });
const misses = new Map();
let here = '';
p.on('console', (m) => {
  const t = m.text();
  if (t.startsWith('[demo] sin grabar')) misses.set(t.slice(18), here);
});
p.on('pageerror', (e) => console.log('ERROR', here, e.message));
await p.goto('http://127.0.0.1:8090/', { waitUntil: 'networkidle' });
const names = { owner: 'Dueña', nutritionist: 'Nutricionista', trainer: 'Entrenador', client: 'Cliente' };
await p.getByRole('button', { name: new RegExp(names[view]) }).first().click();
await p.waitForTimeout(800);
const go = async (to) => {
  await p.evaluate((t) => window.snDemoGo(t), to);
  await p.waitForTimeout(700);
};
for (const path of paths) {
  here = path;
  await go(path);
  const seen = new Map();
  for (let i = 0; i < 60; i++) {
    const hs = await p.$$('main button:visible, main [role=tab]:visible, dialog button:visible').catch(() => []);
    let done = false;
    for (const h of hs) {
      const label = ((await h.innerText().catch(() => '')) || (await h.getAttribute('aria-label').catch(() => '')) || '').trim().slice(0, 60);
      if (!label || SKIP.test(label)) continue;
      const n = seen.get(label) ?? 0;
      const idx = hs.filter(() => true).indexOf(h);
      const sig = `${label}#${idx}`;
      if (seen.has(sig) || n > 3) continue;
      seen.set(sig, 1);
      seen.set(label, n + 1);
      here = `${path} > ${label}`;
      await h.click({ timeout: 1500 }).catch(() => {});
      await p.waitForTimeout(450);
      done = true;
      break;
    }
    if (!done) break;
    const cur = await p.evaluate(() => document.body.dataset.demoPath);
    if (cur !== path.split('?')[0]) await go(path);
  }
  await p.keyboard.press('Escape').catch(() => {});
}
for (const [k, v] of misses) console.log(k, '  <=', v);
await b.close();
