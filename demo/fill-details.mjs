// Completa lo grabado: por cada lista grabada, pide también el detalle de cada elemento (GET ruta/:id).
// Lo agregado va en demo/fixtures/<rol>.extra.json.
// Uso: node demo/fill-details.mjs [rol...]  (después de record.mjs)
import { request } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const ROLES = { owner: 'duena@demo.test', nutritionist: 'nutri@demo.test', trainer: 'entrenador@demo.test', client: 'cliente@demo.test' };
const roles = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(ROLES);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

for (const role of roles) {
  const file = path.resolve('demo/fixtures', `${role}.extra.json`);
  const read = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {});
  const extra = read(file);
  const store = { ...read(path.resolve('demo/fixtures', `${role}.json`)), ...extra };
  const api = await request.newContext({ baseURL: 'http://demo.localhost:5173' });
  const login = await api.post('/api/auth/login', { data: { email: ROLES[role], password: 'Demo12345!' } });
  if (!login.ok()) throw new Error(`${role} login ${login.status()}`);
  const tried = new Set(Object.keys(extra));
  let added = 0;
  for (let round = 0; round < 2; round++) {
    for (const [key, entry] of Object.entries(store)) {
      if (!entry.j || entry.s >= 400) continue;
      const base = key.slice(4).split('?')[0];
      const list = Array.isArray(entry.j) ? entry.j : Array.isArray(entry.j.items) ? entry.j.items : Array.isArray(entry.j.templates) ? entry.j.templates : null;
      if (!list) continue;
      for (const item of list.slice(0, 40)) {
        const id = item?.id;
        if (typeof id !== 'string' || !UUID.test(id)) continue;
        const k = `GET ${base}/${id}`;
        if (tried.has(k)) continue;
        tried.add(k);
        const res = await api.get(`/api${base}/${id}`);
        if (res.status() !== 200) continue;
        const type = res.headers()['content-type'] ?? '';
        const buf = await res.body();
        store[k] = extra[k] = type.includes('json') ? { s: 200, j: JSON.parse(buf.toString('utf8')) } : { s: 200, t: type, b64: buf.toString('base64') };
        added++;
      }
    }
  }
  // Alimentos y ejercicios que usan los planes y las rutinas.
  const refs = new Set();
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        if (k === 'foodId' && typeof x === 'string') refs.add(`/foods/${x}`);
        else if (k === 'exerciseId' && typeof x === 'string') refs.add(`/exercises/${x}`);
        else walk(x);
      }
  };
  Object.values(store).forEach((e) => walk(e.j));
  for (const ref of refs) {
    const k = `GET ${ref}`;
    if (tried.has(k)) continue;
    tried.add(k);
    const res = await api.get(`/api${ref}`);
    if (res.status() !== 200) continue;
    store[k] = extra[k] = { s: 200, j: await res.json() };
    added++;
  }
  fs.writeFileSync(file, JSON.stringify(extra));
  console.log(role, '+', added);
  await api.dispose();
}
