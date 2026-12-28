// Revisa que las pantallas principales tengan datos, con cada cuenta de la demo.
import { api, day, TODAY } from './lib.mjs';
const n = (x) => (Array.isArray(x) ? x.length : Array.isArray(x?.items) ? x.items.length : x == null ? 0 : typeof x === 'object' ? Object.keys(x).length : x);
const out = [];
async function check(who, label, path, pick = (x) => x) {
  try {
    const r = await api(who, 'GET', path);
    out.push(`${who.padEnd(28)} ${label.padEnd(34)} ${JSON.stringify(pick(r)).slice(0, 90)}`);
    return r;
  } catch (e) {
    out.push(`${who.padEnd(28)} ${label.padEnd(34)} ERROR ${e.message.slice(0, 120)}`);
  }
}
const O = 'duena@demo.test', N = 'nutri@demo.test', T = 'entrenador@demo.test', A = 'asistente@demo.test', C = 'cliente@demo.test';
const clients = await check(O, 'clientes (todos)', '/clients?status=all&limit=100', (r) => r.items.length);
const carlos = clients.items.find((c) => c.email === C).id;
await check(O, 'tablero de arranque', '/onboarding/clients', (r) => {
  const rows = r.items ?? r;
  const cols = { todo: 0, doing: 0, done: 0 };
  for (const row of rows) for (const s of row.onboarding.steps) cols[s.state]++;
  return { clientes: rows.length, ...cols };
});
await check(O, 'reportes 30 días', '/reports/clients?days=30', (r) => (r.items ?? r.rows ?? r).length ?? r);
const members = await check(O, 'equipo', '/members', (r) => r.map((m) => `${m.firstName}:${m.status}`));
await check(O, 'agenda 6 semanas', `/appointments?from=${day(-14)}&to=${day(21)}&membershipIds=${members.filter((m) => m.role.key !== 'assistant').map((m) => m.id).join(',')}`, (r) => r.appointments.length);
await check(O, 'solicitudes de citas', '/appointments/requests', n);
await check(O, 'interesados', '/leads?status=all', n);
await check(O, 'solicitudes de datos', '/privacy/requests?state=open', n);
await check(O, 'sitio público', '/site', (r) => r.isPublished);
await check(O, 'avisos (campana)', '/notifications/unread-count', (r) => r);
await check(N, 'mis clientes', '/clients?mine=true', n);
await check(N, 'mensajes', '/conversations', n);
await check(N, 'cuestionarios por revisar', '/questionnaire-reviews', n);
await check(N, 'ficha Carlos: mediciones', `/clients/${carlos}/measurements?limit=50`, n);
await check(N, 'ficha Carlos: consultas', `/clients/${carlos}/consultations?limit=50`, n);
await check(N, 'ficha Carlos: planes', `/clients/${carlos}/meal-plans`, (r) => r.map((p) => p.status));
await check(N, 'ficha Carlos: adherencia', `/clients/${carlos}/adherence?from=${day(-44)}&to=${TODAY}`, (r) => r.averagePct);
await check(N, 'ficha Carlos: fotos', `/clients/${carlos}/photos`, n);
await check(N, 'ficha Carlos: cuestionarios', `/clients/${carlos}/questionnaire/responses`, n);
await check(N, 'ficha Carlos: IA', `/clients/${carlos}/ai/summaries`, n);
await check(N, 'ficha Carlos: avance', `/clients/${carlos}/progress-report?days=90`, (r) => Object.keys(r));
await check(N, 'plantillas de planes', '/meal-plan-templates', n);
await check(N, 'guías', '/learning-resources', n);
await check(T, 'mis clientes', '/clients?mine=true', n);
await check(T, 'rutinas Carlos', `/clients/${carlos}/routines`, (r) => r.map((x) => x.status));
await check(T, 'entrenamientos Carlos', `/clients/${carlos}/workouts`, n);
await check(T, 'plantillas de rutinas', '/routine-templates', n);
await check(T, 'mensajes', '/conversations', n);
await check(A, 'agenda (opciones)', '/appointments/options', (r) => r.professionals.length);
await check(A, 'clientes', '/clients', n);
await check(C, 'portal: checklist hoy', '/portal/checklist', (r) => ({ comidas: r.meals.length, marcadas: r.meals.filter((m) => m.entry).length }));
await check(C, 'portal: adherencia', `/portal/adherence?from=${day(-29)}&to=${TODAY}`, (r) => r.averagePct);
await check(C, 'portal: entrenamiento', '/portal/training', (r) => r.sessions?.length);
await check(C, 'portal: historial entreno', '/portal/training/history', n);
await check(C, 'portal: citas', '/portal/appointments', (r) => ({ proximas: r.upcoming.length, pasadas: r.past.length }));
await check(C, 'portal: mensajes', '/portal/messages', (r) => r.items.length);
await check(C, 'portal: cuestionario', '/portal/questionnaire', (r) => r.current?.status);
await check(C, 'portal: mi avance', '/portal/progress-report?days=90', (r) => Object.keys(r));
await check(C, 'portal: recordatorios', '/portal/reminders', n);
await check(C, 'portal: guías', '/portal/learning-resources', n);
await check(C, 'portal: fotos', '/portal/photos', n);
await check(C, 'portal: mis datos', '/portal/privacy/requests', n);
console.log(out.join('\n'));
