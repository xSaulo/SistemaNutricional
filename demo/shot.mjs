// Capturas de la demo compilada (apps/web/dist-demo servida en :8090).
// Uso: node demo/shot.mjs <vista|site> <ancho> <ruta> [<ruta>...]
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const [, , view, width, ...paths] = process.argv;
fs.mkdirSync('/tmp/shots', { recursive: true });
const b = await chromium.launch({ executablePath: '/tmp/chromium', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: Number(width), height: Number(width) < 600 ? 844 : 860 }, locale: 'es-CR', timezoneId: 'America/Costa_Rica' });
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
p.on('console', (m) => (m.type() === 'error' || m.text().startsWith('[demo]')) && errors.push(m.text()));
await p.goto('http://127.0.0.1:8090/', { waitUntil: 'networkidle' });
const names = { owner: 'Dueña', nutritionist: 'Nutricionista', trainer: 'Entrenador', client: 'Cliente', site: 'Sitio público' };
await p.getByRole('button', { name: new RegExp(names[view]) }).first().click();
await p.waitForTimeout(1500);
let i = 0;
for (const path of paths.length ? paths : ['']) {
  if (path) await p.evaluate((to) => window.snDemoGo(to), path);
  await p.waitForTimeout(1800);
  const name = `/tmp/shots/${view}-${width}-${i++}.png`;
  await p.screenshot({ path: name, fullPage: false });
  const missing = await p.evaluate(() => document.body.innerText.includes('no está en la demostración'));
  console.log(name, path, missing ? 'FALTA' : '');
}
console.log(errors.slice(0, 8).join('\n'));
await b.close();
