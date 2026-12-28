// Pide a la API real las rutas que faltaron en la demo (salida de gaps.mjs) y las agrega a <rol>.extra.json.
// Uso: node demo/gaps.mjs ... > faltan.txt; node demo/fetch-keys.mjs <rol> faltan.txt
import { request } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
const ROLES = { owner: 'duena@demo.test', nutritionist: 'nutri@demo.test', trainer: 'entrenador@demo.test', client: 'cliente@demo.test' };
const [, , role, list] = process.argv;
const keys = [...new Set(fs.readFileSync(list, 'utf8').split('\n').map((l) => l.split('  <=')[0].trim()).filter((l) => l.startsWith('GET /')))];
const file = path.resolve('demo/fixtures', `${role}.extra.json`);
const extra = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
const api = await request.newContext({ baseURL: 'http://demo.localhost:5173' });
await api.post('/api/auth/login', { data: { email: ROLES[role], password: 'Demo12345!' } });
let n = 0;
for (const key of keys) {
  const res = await api.get(`/api${key.slice(4)}`);
  const type = res.headers()['content-type'] ?? '';
  const buf = await res.body();
  if (res.status() >= 500) continue;
  extra[key] = type.includes('json') ? { s: res.status(), j: buf.length ? JSON.parse(buf.toString('utf8')) : null } : { s: res.status(), t: type, b64: buf.toString('base64') };
  n++;
}
fs.writeFileSync(file, JSON.stringify(extra));
console.log(role, '+', n, 'de', keys.length);
await api.dispose();
