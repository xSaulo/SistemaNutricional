// Parte B de la demo: portal de clientes, agenda, cuestionario, historia de
// cumplimiento y entrenamientos, chat, fotos, IA, datos del titular, guías,
// sitio público e interesados. La corre seed-rich.mjs.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { api, addDays, cr, day, DAYS, log, mondayOf, PASSWORD, publicApi, q, rng, sleep, sql, sqlFile, TODAY, waitForToken, weekday } from './lib.mjs';
import { ctx, CLIENTS, loadTeam, loadClients, loadServices, OWNER, NUTRI, TRAINER, ASSISTANT, CLIENT, IMG } from './parts-a.mjs';

const HERE = new URL('.', import.meta.url).pathname;
const PORTAL = { carlos: CLIENT, maria: 'mariafer.solano@demo.test', jose: 'josepablo.araya@demo.test', valeria: 'valeria.chaves@demo.test', kevin: 'kevin.salas@demo.test' };

// -----------------------------------------------------------------------------
// Acceso al portal de otros clientes (invitación desde la ficha)
// -----------------------------------------------------------------------------
export async function portal() {
  await loadClients();
  for (const key of ['maria', 'jose', 'valeria', 'kevin']) {
    const detail = await api(OWNER, 'GET', `/clients/${ctx.c[key]}`);
    if (detail.hasPortalAccess) continue;
    const since = Date.now();
    await api(OWNER, 'POST', `/clients/${ctx.c[key]}/portal-invitation`);
    const token = await waitForToken(PORTAL[key], since);
    await publicApi('POST', '/auth/accept-invitation', { token, password: PASSWORD });
  }
  log('portal: Carlos, María Fernanda, José Pablo, Valeria y Kevin con acceso');
}

// -----------------------------------------------------------------------------
// Agenda
// -----------------------------------------------------------------------------
export async function appointments() {
  await loadTeam();
  await loadClients();
  await loadServices();
  const P = { n: ctx.m[NUTRI], d: ctx.m[TRAINER], a: ctx.m[OWNER] };
  const to = day(21);
  ctx.orgId ??= sql(`SELECT id FROM organizations WHERE slug = 'demo'`);
  // La agenda no lista las canceladas: se revisa en la base para no repetir citas.
  const exists = (clientId, startsAt) =>
    Number(sql(`SELECT count(*) FROM appointments WHERE organization_id = '${ctx.orgId}' AND client_id = '${clientId}' AND starts_at = '${startsAt}'::timestamptz`)) > 0;
  // [cliente, profesional, servicio, fecha, hora, estado final, extra]
  const list = [
    ['andres', 'n', 'inicial', '2026-12-14', '09:00', 'complete'],
    ['carlos', 'd', 'entreno', '2026-12-14', '17:00', 'complete'],
    ['maria', 'n', 'control', '2026-12-15', '10:00', 'complete'],
    ['jose', 'd', 'evaluacion', '2026-12-16', '08:00', 'complete'],
    ['esteban', 'n', 'control', '2026-12-17', '14:00', 'no_show'],
    ['paola', 'n', 'inicial', '2026-12-18', '10:00', 'complete'],
    ['kevin', 'd', 'entreno', '2026-12-18', '15:00', 'complete'],
    ['valeria', 'd', 'evaluacion', '2026-12-21', '09:00', 'complete'],
    ['carlos', 'n', 'control', '2026-12-21', '17:15', 'complete'],
    ['gabriela', 'n', 'inicial', '2026-12-22', '11:00', 'cancel', { reason: 'Se le complicó por el trabajo; reprogramada para el 28.' }],
    ['daniel', 'd', 'evaluacion', '2026-12-23', '16:00', 'complete'],
    ['kevin', 'd', 'entreno', '2026-12-26', '08:00', 'complete'],
    ['valeria', 'n', 'online', TODAY, '19:30', 'confirmed', { mode: 'online', meetingUrl: 'https://meet.google.com/brt-vlch-cr1', notes: 'Revisar la carga de carbohidratos antes del fondo largo del martes.' }],
    ['maria', 'n', 'control', day(1), '08:00', 'confirmed'],
    ['gabriela', 'n', 'inicial', day(1), '10:15', 'confirmed', { notes: 'Traer exámenes de sangre recientes.' }],
    ['carlos', 'd', 'entreno', day(1), '17:00', 'confirmed', { notes: 'Sesión de torso: probar 52,5 kg en press de banca.' }],
    ['lucia', 'a', 'inicial', day(2), '09:00', 'confirmed', { notes: 'Vino por el sitio web. Quiere bajar de peso antes de su boda.' }],
    ['andres', 'n', 'online', day(2), '14:00', 'confirmed', { mode: 'online', meetingUrl: 'https://meet.google.com/brt-andq-cr2' }],
    ['jose', 'd', 'entreno', day(3), '07:00', 'confirmed'],
    ['paola', 'n', 'control', day(3), '15:00', 'confirmed', { notes: 'Entregar plan alimenticio y explicar porciones.' }],
    ['valeria', 'd', 'entreno', day(4), '09:00', 'confirmed'],
    ['carlos', 'n', 'control', '2027-01-04', '17:00', 'confirmed', { notes: 'Traer el examen de lípidos de enero.' }],
    ['esteban', 'n', 'control', '2027-01-05', '10:00', 'confirmed', { notes: 'Retoma después de la pausa.' }],
    ['daniel', 'd', 'entreno', '2027-01-06', '08:00', 'confirmed'],
    ['valeria', 'n', 'online', '2027-01-07', '13:00', 'confirmed', { mode: 'online', meetingUrl: 'https://meet.google.com/brt-vlch-cr3' }],
    ['kevin', 'd', 'evaluacion', '2027-01-08', '16:00', 'cancel', { reason: 'Viaja con el equipo; él vuelve a agendar.' }],
    ['maria', 'n', 'control', '2027-01-11', '09:00', 'confirmed'],
    ['jose', 'n', 'control', '2027-01-12', '10:00', 'confirmed'],
    ['gabriela', 'n', 'control', '2027-01-14', '15:00', 'confirmed'],
  ];
  let created = 0;
  for (const [key, p, svc, date, time, final, extra = {}] of list) {
    const startsAt = cr(date, time);
    if (exists(ctx.c[key], startsAt)) continue;
    const appt = await api(OWNER, 'POST', '/appointments', {
      clientId: ctx.c[key], membershipId: P[p], serviceId: ctx.svc[svc], startsAt, mode: extra.mode ?? 'in_person',
      location: (extra.mode ?? 'in_person') === 'in_person' ? 'Clínica Brote, Sabana Norte, consultorio 2' : null, meetingUrl: extra.meetingUrl ?? null, notes: extra.notes ?? null,
    });
    created++;
    if (final === 'complete' || final === 'no_show' || final === 'cancel') {
      await api(OWNER, 'POST', `/appointments/${appt.id}/status`, { action: final, reason: extra.reason ?? null });
    }
  }
  // Solicitudes desde el portal (quedan por confirmar)
  const requests = [
    ['carlos', 'd', 'entreno', day(3), 'Quisiera una sesión extra para trabajar pierna antes de Año Nuevo.'],
    ['maria', 'n', 'online', '2027-01-06', 'Prefiero en línea porque los niños están de vacaciones.'],
    ['jose', 'd', 'evaluacion', '2027-01-09', 'Para medir el avance de fuerza.'],
  ];
  const pending = await api(OWNER, 'GET', '/appointments/requests');
  const pendingList = Array.isArray(pending) ? pending : (pending.items ?? []);
  for (const [key, p, svc, date, notes] of requests) {
    if (pendingList.some((a) => a.clientId === ctx.c[key])) continue;
    const slots = await api(PORTAL[key], 'GET', `/portal/appointments/slots?membershipId=${P[p]}&serviceId=${ctx.svc[svc]}&from=${date}&to=${addDays(date, 6)}`);
    const slot = slots.slots.find((s) => new Date(s.startsAt).getUTCHours() >= 14) ?? slots.slots[0];
    if (!slot) continue;
    await api(PORTAL[key], 'POST', '/portal/appointments', { membershipId: P[p], serviceId: ctx.svc[svc], startsAt: slot.startsAt, mode: svc === 'online' ? 'online' : 'in_person', notes });
  }
  // Kevin queda sin próxima cita (columna «Próxima cita» del tablero de arranque)
  const after = await api(OWNER, 'GET', `/appointments?from=${TODAY}&to=${to}&membershipIds=${Object.values(P).join(',')}`);
  for (const a of after.appointments) {
    if (a.clientId === ctx.c.kevin && ['requested', 'confirmed'].includes(a.status)) await api(OWNER, 'POST', `/appointments/${a.id}/status`, { action: 'cancel', reason: 'Viaja con el equipo; él vuelve a agendar.' });
  }
  log(`agenda: ${created} citas nuevas y ${requests.length} solicitudes del portal`);
}

// -----------------------------------------------------------------------------
// Cuestionario semanal: versión propia, horarios e historia
// -----------------------------------------------------------------------------
export async function questionnaire() {
  await loadClients();
  const templates = await api(NUTRI, 'GET', '/questionnaire-templates');
  let own = templates.find((t) => t.name === 'Cuestionario semanal Brote' && t.status === 'published');
  if (!own) {
    const draft = templates.find((t) => t.name === 'Cuestionario semanal Brote');
    const platform = templates.find((t) => t.isPlatform ?? !t.organizationId) ?? templates[0];
    const base = await api(NUTRI, 'GET', `/questionnaire-templates/${platform.id}`);
    const t = draft ?? (await api(NUTRI, 'POST', '/questionnaire-templates', { name: 'Cuestionario semanal Brote', fromId: platform.id }));
    const questions = base.questions.map((x) => ({ key: x.key, prompt: x.prompt, questionType: x.questionType, scaleMin: x.scaleMin, scaleMax: x.scaleMax, options: x.options, isRequired: x.isRequired }));
    questions.splice(5, 0,
      { key: 'water_glasses', prompt: '¿Cuántos vasos de agua tomaste en promedio por día?', questionType: 'number', isRequired: false },
      { key: 'hunger', prompt: '¿Cuánta hambre sentiste entre comidas?', questionType: 'scale', scaleMin: 1, scaleMax: 10, isRequired: false },
      { key: 'free_meal', prompt: '¿Hiciste comidas fuera del plan?', questionType: 'single_choice', options: ['Ninguna', '1 o 2', '3 o más'], isRequired: false },
    );
    await api(NUTRI, 'PUT', `/questionnaire-templates/${t.id}`, { name: 'Cuestionario semanal Brote', description: 'Cómo te fue esta semana: ánimo, energía, sueño, plan y entrenamiento. Toma 3 minutos.', questions });
    own = await api(NUTRI, 'POST', `/questionnaire-templates/${t.id}/publish`);
  }
  ctx.qTemplate = own.id;
  const schedules = { carlos: '2026-11-08', maria: '2026-11-29', jose: '2026-11-22', valeria: '2026-12-06' };
  for (const [key, startsOn] of Object.entries(schedules)) {
    await api(NUTRI, 'PUT', `/clients/${ctx.c[key]}/questionnaire/schedule`, { templateId: own.id, dayOfWeek: 7, sendTime: '18:00', everyNWeeks: 1, responseWindowHours: 48, startsOn, isActive: true });
  }
  // El horario existe desde su inicio (si no, el envío de hoy no cuenta como "ya existía").
  ctx.orgId ??= sql(`SELECT id FROM organizations WHERE slug = 'demo'`);
  sql(`UPDATE client_questionnaire_schedules SET created_at = (starts_on - 1)::timestamptz WHERE organization_id = '${ctx.orgId}' AND created_at > starts_on`);
  log('cuestionario: versión propia publicada y horario los domingos a las 6 p. m. para 4 clientes');
}

// Respuestas de semanas pasadas (SQL) y revisión de algunas por la API
const ANSWER_TEXT = {
  difficulties: [
    'Los sábados en la noche me cuesta no picar.', 'Me tocó almorzar fuera dos días por reuniones.', 'Dormí poco el miércoles por un deploy en el trabajo.',
    'Las fiestas de fin de año en la oficina, mucho bocadillo.', 'Nada en especial, semana tranquila.', 'Me dio pereza entrenar el viernes.', 'Los tamales del 24.',
  ],
  improvements: [
    'Ya preparo el almuerzo la noche anterior.', 'Subí el peso en sentadilla.', 'Tomé más agua con la botella de 1 litro.', 'Cené antes de las 8 casi todos los días.',
    'Me siento con más energía en la tarde.', 'El pantalón ya me queda flojo.', 'Caminé 10 000 pasos tres días.',
  ],
  comments: ['¡Gracias por los consejos!', null, '¿Puedo cambiar la merienda de la tarde por fruta?', null, 'Me encantó la receta de picadillo.', null, 'Nos vemos el 4 de enero.'],
};
function historySqlQuestionnaire() {
  const lines = [];
  const plan = { carlos: 7, maria: 3, jose: 4, valeria: 2 };
  for (const [key, weeks] of Object.entries(plan)) {
    const client = ctx.c[key];
    const r = rng(`q-${key}`);
    const lastSunday = addDays(mondayOf(TODAY), -1); // domingo de la semana pasada
    for (let w = weeks - 1; w >= 0; w--) {
      const sendDate = addDays(lastSunday, -7 * w);
      const periodStart = mondayOf(addDays(sendDate, -1));
      const submittedHour = 18 + Math.floor(r() * 4);
      const sent = `${sendDate} 18:00-06`;
      const submitted = `${sendDate} ${String(submittedHour).padStart(2, '0')}:${String(Math.floor(r() * 59)).padStart(2, '0')}-06`;
      const prog = (weeks - w) / weeks; // 0..1 hacia hoy
      const v = (base, gain) => Math.max(1, Math.min(10, Math.round(base + gain * prog + (r() - 0.5) * 2)));
      const answers = {
        feeling: v(6, 2.5), energy: v(5.5, 3), sleep_quality: v(5, 2), plan_adherence: v(6.5, 2), training_adherence: v(6, 3), water_glasses: 5 + Math.round(prog * 3 + r()),
        hunger: v(6, -3), free_meal: prog > 0.6 ? (r() > 0.5 ? 'Ninguna' : '1 o 2') : '1 o 2',
        difficulties: ANSWER_TEXT.difficulties[(weeks - w + key.length) % 7], improvements: ANSWER_TEXT.improvements[(weeks - w + key.length) % 7], comments: ANSWER_TEXT.comments[(weeks - w) % 7],
      };
      if (key === 'carlos' && sendDate === '2026-12-20') {
        answers.difficulties = 'Se vienen los tamales y la cena del 24 en la casa de mi mamá. Me da miedo echar a perder el avance.';
        answers.plan_adherence = 7;
      }
      lines.push(`
WITH resp AS (
  INSERT INTO questionnaire_responses (organization_id, client_id, template_id, schedule_id, period_start, sent_at, due_at, submitted_at, status, created_at, updated_at)
  SELECT '${ctx.orgId}', '${client}', s.template_id, s.id, '${periodStart}', '${sent}', '${sent}'::timestamptz + interval '48 hours', '${submitted}', 'submitted', '${sent}', '${submitted}'
  FROM client_questionnaire_schedules s WHERE s.organization_id = '${ctx.orgId}' AND s.client_id = '${client}'
  ON CONFLICT (organization_id, client_id, period_start) DO NOTHING
  RETURNING id, template_id
)
INSERT INTO questionnaire_answers (organization_id, response_id, question_id, client_id, question_key, period_start, value_number, value_text, value_json)
SELECT '${ctx.orgId}', resp.id, qq.id, '${client}', qq.key, '${periodStart}',
  CASE WHEN qq.question_type IN ('scale','number') THEN (a.val #>> '{}')::numeric END,
  CASE WHEN qq.question_type IN ('text','long_text','single_choice') THEN a.val #>> '{}' END,
  CASE WHEN qq.question_type = 'multiple_choice' THEN a.val END
FROM resp JOIN questionnaire_questions qq ON qq.template_id = resp.template_id
JOIN jsonb_each(${q(JSON.stringify(Object.fromEntries(Object.entries(answers).filter(([, x]) => x !== null))))}::jsonb) a(key, val) ON a.key = qq.key;`);
    }
  }
  return lines.join('\n');
}

// -----------------------------------------------------------------------------
// Historia de cumplimiento y entrenamientos (SQL) + recálculo con la API
// -----------------------------------------------------------------------------
const PROFILES = {
  carlos: { from: '2026-11-09', meal: [0.72, 0.9], supp: [0.7, 0.9], water: [0.7, 1.0], work: [0.78, 0.92] },
  maria: { from: day(-30), meal: [0.6, 0.78], supp: [0.6, 0.8], water: [0.55, 0.85], work: [0, 0] },
  jose: { from: day(-30), meal: [0.82, 0.92], supp: [0.8, 0.9], water: [0.8, 1.0], work: [0.85, 0.95] },
  valeria: { from: day(-21), meal: [0.85, 0.95], supp: [0.8, 0.9], water: [0.85, 1.05], work: [0.88, 0.95] },
  kevin: { from: day(-20), meal: [0.65, 0.8], supp: [0, 0], water: [0.6, 0.85], work: [0.7, 0.85] },
};
const mask = (m, date) => (m & (1 << weekday(date))) !== 0;
const utc = (date, hhmm, plusMin = 0) => {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(Date.parse(`${date}T00:00:00-06:00`) + ((h * 60 + m + plusMin) * 60_000));
  return d.toISOString();
};
const nowCr = () => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Costa_Rica', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
  return p;
};

async function loadPlans() {
  const out = {};
  for (const key of Object.keys(PROFILES)) {
    const client = ctx.c[key];
    const plans = await api(OWNER, 'GET', `/clients/${client}/meal-plans`);
    const active = plans.find((p) => p.status === 'active');
    const routines = await api(OWNER, 'GET', `/clients/${client}/routines`);
    const routine = routines.find((p) => p.status === 'active');
    // Los suplementos del checklist viven en «Medicamentos y suplementos» (D156).
    const medications = await api(OWNER, 'GET', `/clients/${client}/medications`);
    out[key] = {
      supplements: medications.filter((m) => m.isActive && m.daysOfWeek != null),
      plan: active ? await api(OWNER, 'GET', `/clients/${client}/meal-plans/${active.id}`) : null,
      routine: routine ? await api(OWNER, 'GET', `/clients/${client}/routines/${routine.id}`) : null,
    };
  }
  return out;
}

function lerp([a, b], t) {
  return a + (b - a) * t;
}

function historySqlDaily(structures) {
  const lines = [];
  const now = nowCr();
  for (const [key, prof] of Object.entries(PROFILES)) {
    const client = ctx.c[key];
    const user = sql(`SELECT user_id FROM clients WHERE organization_id = '${ctx.orgId}' AND id = '${client}'`) || null;
    const { plan, routine, supplements } = structures[key];
    const r = rng(`hist-${key}`);
    const start = prof.from > (plan?.validFrom ?? prof.from) ? prof.from : plan?.validFrom ?? prof.from;
    const from = prof.from > start ? prof.from : start;
    lines.push(`DELETE FROM checklist_entries WHERE organization_id = '${ctx.orgId}' AND client_id = '${client}' AND entry_date BETWEEN '${from}' AND '${TODAY}';`);
    lines.push(`DELETE FROM workout_logs WHERE organization_id = '${ctx.orgId}' AND client_id = '${client}' AND performed_on BETWEEN '${from}' AND '${TODAY}';`);
    const total = Math.max(1, Math.round((Date.parse(TODAY) - Date.parse(from)) / 86_400_000));
    let week = 0;
    for (let i = 0, date = from; date <= TODAY; i++, date = addDays(date, 1)) {
      const t = i / total;
      const holiday = ['2026-12-24', '2026-12-25', '2026-12-31'].includes(date);
      const weekend = weekday(date) >= 5;
      const factor = holiday ? 0.55 : weekend ? 0.88 : 1;
      const isToday = date === TODAY;
      const rows = [];
      if (plan) {
        for (const meal of plan.meals) {
          if (!mask(meal.daysOfWeek, date)) continue;
          if (isToday && meal.scheduledTime && meal.scheduledTime > now) continue;
          const p = lerp(prof.meal, t) * factor;
          const roll = r();
          if (roll < p) {
            const opt = meal.options.length ? meal.options[Math.floor(r() * meal.options.length)].id : null;
            rows.push(`('${ctx.orgId}', '${date}', '${client}', 'meal', '${meal.id}', '${plan.id}', 'done', ${opt ? `'${opt}'` : 'NULL'}, NULL, NULL, '${utc(date, meal.scheduledTime ?? '12:00', Math.floor(r() * 40))}', ${user ? `'${user}'` : 'NULL'})`);
          } else if (roll < p + 0.08) {
            const note = ['Comí fuera con la familia.', 'No me dio tiempo.', 'Me la salté por una reunión.', null][Math.floor(r() * 4)];
            rows.push(`('${ctx.orgId}', '${date}', '${client}', 'meal', '${meal.id}', '${plan.id}', 'skipped', NULL, NULL, ${q(note)}, '${utc(date, meal.scheduledTime ?? '12:00', 90)}', ${user ? `'${user}'` : 'NULL'})`);
          }
        }
        for (const s of supplements) {
          if (!mask(s.daysOfWeek, date)) continue;
          if (isToday && s.scheduledTime && s.scheduledTime > now) continue;
          if (r() < lerp(prof.supp, t) * factor) rows.push(`('${ctx.orgId}', '${date}', '${client}', 'supplement', '${s.id}', '${plan.id}', 'done', NULL, NULL, NULL, '${utc(date, s.scheduledTime ?? '12:00', 10)}', ${user ? `'${user}'` : 'NULL'})`);
        }
        if (plan.waterGoalMl) {
          const target = plan.waterGoalMl * lerp(prof.water, t) * factor * (isToday ? 0.7 : 1) * (0.85 + r() * 0.3);
          let total = 0;
          let hour = 8;
          while (total + 250 <= target + 120 && hour < 21) {
            const ml = r() < 0.3 ? 500 : 250;
            total += ml;
            rows.push(`('${ctx.orgId}', '${date}', '${client}', 'water', NULL, '${plan.id}', 'done', NULL, ${ml}, NULL, '${utc(date, `${String(hour).padStart(2, '0')}:00`, Math.floor(r() * 50))}', ${user ? `'${user}'` : 'NULL'})`);
            hour += 1 + Math.floor(r() * 2);
          }
        }
      }
      if (rows.length) lines.push(`INSERT INTO checklist_entries (organization_id, entry_date, client_id, item_type, ref_id, plan_id, status, meal_option_id, quantity_ml, note, recorded_at, recorded_by) VALUES\n${rows.join(',\n')};`);
      // Entrenamientos
      if (routine && !isToday && date >= (routine.validFrom ?? from)) {
        if (weekday(date) === 0) week++;
        for (const s of routine.sessions) {
          if (!mask(s.daysOfWeek, date)) continue;
          const p = lerp(prof.work, t) * (holiday ? 0.3 : 1);
          const roll = r();
          if (roll > p + 0.06) continue; // no registró
          const status = roll < p * 0.88 ? 'completed' : roll < p ? 'partial' : 'skipped';
          const effort = status === 'skipped' ? null : 6 + Math.floor(r() * 3);
          const rating = status === 'skipped' ? null : 3 + Math.floor(r() * 3);
          const comment = status === 'skipped' ? ['Llegué muy tarde del trabajo.', 'Me sentía con gripe.', 'Viaje familiar.'][Math.floor(r() * 3)] : r() < 0.35 ? ['Me sentí muy bien, con fuerza.', 'Subí peso en el primer ejercicio.', 'Me costó el cardio al final.', 'El hombro bien, sin molestias.', 'Buena sesión, sudé bastante.'][Math.floor(r() * 5)] : null;
          const done = utc(date, s.scheduledTime ?? '18:00', 70);
          lines.push(`INSERT INTO workout_logs (organization_id, client_id, routine_id, session_id, performed_on, status, perceived_effort, rating, comment, duration_min, completed_at, recorded_by, created_at, updated_at)
VALUES ('${ctx.orgId}', '${client}', '${routine.id}', '${s.id}', '${date}', '${status}', ${effort ?? 'NULL'}, ${rating ?? 'NULL'}, ${q(comment)}, ${status === 'skipped' ? 'NULL' : 50 + Math.floor(r() * 25)}, ${status === 'skipped' ? 'NULL' : `'${done}'`}, ${user ? `'${user}'` : 'NULL'}, '${done}', '${done}');`);
          if (status === 'skipped') continue;
          const exRows = s.exercises.map((e, idx) => {
            const completed = status === 'completed' || idx < s.exercises.length - 2;
            const base = parseFloat((e.load ?? '').replace(',', '.')) || null;
            const reps = parseInt(e.reps ?? '', 10) || null;
            const sets = Array.from({ length: completed ? e.sets ?? 3 : Math.max(1, (e.sets ?? 3) - 2) }, () => ({ reps, loadKg: base ? Math.round((base * (0.9 + 0.12 * t)) * 2) / 2 : null }));
            return `('${ctx.orgId}', (SELECT id FROM workout_logs WHERE organization_id = '${ctx.orgId}' AND client_id = '${client}' AND session_id = '${s.id}' AND performed_on = '${date}'), '${e.id}', ${completed}, ${q(JSON.stringify(sets))}::jsonb, NULL)`;
          });
          lines.push(`INSERT INTO workout_log_exercises (organization_id, workout_log_id, routine_exercise_id, completed, sets_done, note) VALUES\n${exRows.join(',\n')};`);
        }
      }
    }
    void week;
  }
  return lines.join('\n');
}

export async function history() {
  await loadClients();
  ctx.orgId ??= sql(`SELECT id FROM organizations WHERE slug = 'demo'`);
  const structures = await loadPlans();
  const file = join(HERE, 'generated-history.sql');
  const body = [
    '-- Generado por demo/seed-rich.mjs: historia que la API no deja fechar hacia atrás.',
    'BEGIN;',
    `SELECT set_config('app.org_id', '${ctx.orgId}', true);`,
    historySqlDaily(structures),
    historySqlQuestionnaire(),
    'COMMIT;',
  ].join('\n');
  writeFileSync(file, body);
  sqlFile(file);
  // daily_adherence con el servicio de la API (misma fórmula que el portal)
  const jobs = Object.entries(PROFILES).map(([key, p]) => `${ctx.c[key]}:${p.from}:${TODAY}`);
  execFileSync('node', [join(HERE, 'recompute-adherence.cjs'), ctx.orgId, ...jobs], { stdio: 'inherit' });
  // Revisar algunos cuestionarios (por la API, como lo haría la nutricionista)
  const reviewNotes = [
    'Muy bien la semana. Seguí con la botella de agua en el escritorio.',
    'Excelente que prepares el almuerzo el día antes. Probá la opción de salmón una vez por semana.',
    'Para el sábado en la noche: dejá fruta picada lista en la refri.',
    'Buen avance con la sentadilla. Dormir 7 horas te va a ayudar con los antojos.',
    'Para la cena del 24: un plato de lo que más te guste, sin repetir, y caminata el 25 en la mañana.',
  ];
  for (const key of ['carlos', 'maria', 'jose']) {
    const list = await api(NUTRI, 'GET', `/clients/${ctx.c[key]}/questionnaire/responses`);
    const items = (Array.isArray(list) ? list : list.items).filter((x) => x.status === 'submitted' && !x.reviewedAt);
    const sorted = items.sort((a, b) => (a.periodStart < b.periodStart ? -1 : 1));
    const toReview = key === 'carlos' ? sorted.slice(0, Math.max(0, sorted.length - 2)) : sorted.slice(0, Math.max(0, sorted.length - 1));
    for (const [i, resp] of toReview.entries()) {
      await api(NUTRI, 'POST', `/clients/${ctx.c[key]}/questionnaire/responses/${resp.id}/review`, { notes: reviewNotes[i % reviewNotes.length] });
    }
  }
  // El de esta semana queda pendiente para contestarlo en la demo
  for (const key of ['carlos', 'maria']) await api(PORTAL[key], 'GET', '/portal/questionnaire');
  log('historia: checklist y agua, entrenamientos, cuestionarios y daily_adherence recalculado');
}

// -----------------------------------------------------------------------------
// Recordatorios propios
// -----------------------------------------------------------------------------
export async function reminders() {
  const mine = await api(CLIENT, 'GET', '/portal/reminders');
  const list = Array.isArray(mine) ? mine : (mine.items ?? mine.rules ?? []);
  const want = [
    { itemType: 'water', title: 'Tomar un vaso de agua', timeOfDay: '10:30', daysOfWeek: DAYS.todos, graceMinutes: 0 },
    { itemType: 'water', title: 'Llenar la botella antes de salir', timeOfDay: '15:00', daysOfWeek: DAYS.habiles, graceMinutes: 0 },
    { itemType: 'custom', title: 'Dejar listo el almuerzo de mañana', timeOfDay: '21:00', daysOfWeek: DAYS.dom | DAYS.lun | DAYS.mar | DAYS.mie | DAYS.jue, graceMinutes: 0 },
  ];
  for (const w of want) if (!list.some((x) => x.title === w.title)) await api(CLIENT, 'POST', '/portal/reminders', w);
  await loadClients();
  const team = await api(NUTRI, 'GET', `/clients/${ctx.c.maria}/reminders`);
  const tl = Array.isArray(team) ? team : (team.items ?? team.rules ?? []);
  if (!tl.some((x) => x.title === 'Tomar agua')) await api(NUTRI, 'POST', `/clients/${ctx.c.maria}/reminders`, { itemType: 'water', title: 'Tomar agua', timeOfDay: '11:00', daysOfWeek: DAYS.todos, graceMinutes: 30 });
  log('recordatorios: 3 de Carlos y 1 de María además de los del plan y la rutina');
}

// -----------------------------------------------------------------------------
// Chat (por la API y después se fechan hacia atrás)
// -----------------------------------------------------------------------------
const CHATS = {
  carlos: [
    ['n', '2026-11-09 19:10', '¡Hola, Carlos! Ya te publiqué el plan de la fase 2 en el portal. Revisalo y me contás si tenés dudas con las opciones.'],
    ['c', '2026-11-09 20:02', '¡Gracias, Laura! Lo vi. ¿El gallo pinto puede ser con natilla?'],
    ['n', '2026-11-10 07:45', 'Sí, una cucharada pequeña. Mejor si es natilla liviana.'],
    ['d', '2026-11-11 08:30', 'Carlos, ya tenés la rutina nueva. Hoy miércoles toca pierna: calentá bien la rodilla antes de la sentadilla.'],
    ['c', '2026-11-11 21:15', 'Listo, Diego. Me costaron las zancadas pero las terminé 💪'],
    ['d', '2026-11-12 06:50', '¡Muy bien! Es normal sentir las piernas pesadas un par de días.'],
    ['c', '2026-11-24 13:05', 'Laura, hoy me tocó almuerzo de la empresa en un restaurante. ¿Qué pido?'],
    ['n', '2026-11-24 13:20', 'Buscá un casado con pescado o pollo a la plancha, ensalada sin aderezo cremoso y frescos sin azúcar. ¡Tranquilo!'],
    ['c', '2026-12-02 18:40', 'Diego, ¿puedo cambiar la sesión del viernes al sábado esta semana?'],
    ['d', '2026-12-02 19:05', 'Claro, el sábado en la mañana tengo campo a las 8. Te lo dejo apartado.'],
    ['n', '2026-12-07 18:10', 'Gran control hoy: 85,3 kg y 2 cm menos de cintura. ¡Seguí así!'],
    ['c', '2026-12-07 18:32', '¡Qué alegría! Ya me quedan flojas las camisas.'],
    ['c', '2026-12-20 20:15', 'Laura, ¿alguna recomendación para la cena del 24? Mi mamá hace tamales y pierna.'],
    ['n', '2026-12-21 08:05', 'Disfrutá un tamal y una porción de pierna, con bastante ensalada. Tomá agua durante el día y caminá el 25 en la mañana. Un día no borra el avance.'],
    ['c', '2026-12-26 10:20', '¡Sobreviví a la Navidad! Comí un tamal y medio 😅 Hoy vuelvo al plan.'],
    ['d', '2026-12-26 11:00', '¡Bien ahí! El lunes probamos 52,5 kg en press de banca.'],
    ['c', 'today -40', '¿Mañana a las 5 sigue en pie la sesión, Diego?'],
  ],
  maria: [
    ['n', '2026-11-23 15:00', 'Hola, María Fernanda. Te dejé el plan en el portal y la guía de porciones con la mano.'],
    ['c', '2026-11-23 19:40', 'Muchas gracias. ¿La avena puede ser con agua?'],
    ['n', '2026-11-24 07:30', 'Sí, con agua o mitad agua y mitad leche descremada.'],
    ['c', '2026-12-15 12:10', 'Gracias por la cita de hoy, ya me siento con más energía.'],
    ['c', 'today -15', 'Laura, ¿puedo pasar la cita del lunes a la tarde?'],
  ],
  jose: [
    ['d', '2026-11-16 09:00', 'José Pablo, bienvenido. Empezamos con 4 días por semana, cuerpo completo A y B.'],
    ['c', '2026-11-16 12:30', '¡Perfecto! Mañana empiezo a las 6:30.'],
    ['n', '2026-12-16 10:00', 'Recordá el batido después de entrenar, te ayuda a llegar a la proteína del día.'],
  ],
};
export async function chat() {
  await loadClients();
  ctx.orgId ??= sql(`SELECT id FROM organizations WHERE slug = 'demo'`);
  const who = { n: NUTRI, d: TRAINER };
  for (const [key, msgs] of Object.entries(CHATS)) {
    const client = ctx.c[key];
    const count = Number(sql(`SELECT count(*) FROM messages WHERE organization_id = '${ctx.orgId}' AND client_id = '${client}'`));
    if (count >= msgs.length) continue;
    sql(`DELETE FROM messages WHERE organization_id = '${ctx.orgId}' AND client_id = '${client}'`);
    const sent = [];
    for (const [from, , body] of msgs) {
      const m = from === 'c' ? await api(PORTAL[key], 'POST', '/portal/messages', { body }) : await api(who[from], 'POST', `/clients/${client}/messages`, { body });
      sent.push(m.id);
    }
    // Fechas reales de la conversación
    const now = Date.now();
    const at = (s) => (s.startsWith('today') ? new Date(now + Number(s.split(' ')[1]) * 60_000).toISOString() : `${s.replace(' ', 'T')}:00-06:00`);
    const updates = msgs.map(([, when], i) => `UPDATE messages SET created_at = '${at(when)}' WHERE organization_id = '${ctx.orgId}' AND id = '${sent[i]}';`);
    const lastAt = at(msgs[msgs.length - 1][1]);
    sql(`BEGIN; ${updates.join(' ')}
      UPDATE conversations SET last_message_at = '${lastAt}', created_at = '${at(msgs[0][1])}' WHERE organization_id = '${ctx.orgId}' AND client_id = '${client}';
      UPDATE conversation_participants p SET last_read_at = CASE WHEN p.role = 'client' THEN '${lastAt}'::timestamptz ELSE '${lastAt}'::timestamptz - interval '1 minute' END
        FROM conversations c WHERE c.organization_id = p.organization_id AND c.id = p.conversation_id AND c.client_id = '${client}';
      COMMIT;`);
  }
  log('chat: Carlos (17 mensajes con Laura y Diego), María Fernanda y José Pablo');
}

// -----------------------------------------------------------------------------
// Fotos de progreso
// -----------------------------------------------------------------------------
export async function photos() {
  await loadClients();
  const existing = await api(NUTRI, 'GET', `/clients/${ctx.c.carlos}/photos`);
  const items = existing.items ?? existing;
  const want = [
    ['foto-frente-1.jpg', '2026-08-31', 'front', 'Inicio del programa'],
    ['foto-lado-1.jpg', '2026-08-31', 'side', 'Inicio del programa'],
    ['foto-frente-2.jpg', '2026-10-12', 'front', 'Control de octubre'],
    ['foto-frente-3.jpg', '2026-11-09', 'front', 'Arranque de la fase 2'],
    ['foto-frente-4.jpg', '2026-12-21', 'front', 'Antes de Navidad'],
    ['foto-lado-2.jpg', '2026-12-21', 'side', 'Antes de Navidad'],
  ];
  for (const [file, takenOn, pose, notes] of want) {
    if (items.some((p) => p.takenOn === takenOn && p.pose === pose)) continue;
    await api(NUTRI, 'POST', `/clients/${ctx.c.carlos}/photos?takenOn=${takenOn}&pose=${pose}&notes=${encodeURIComponent(notes)}`, undefined, { raw: readFileSync(join(IMG, file)), contentType: 'image/jpeg' });
  }
  log('fotos de progreso: 6 de Carlos (ilustraciones, no personas reales)');
}

// -----------------------------------------------------------------------------
// IA de apoyo, datos del titular, guías
// -----------------------------------------------------------------------------
const AI_TEXT = `## Resumen de los últimos 90 días
El peso bajó de forma constante, cerca de medio kilo por semana, con una reducción clara de la cintura y de los pliegues. La masa magra se mantuvo, lo que indica que la pérdida fue sobre todo de grasa.

## Lo que va bien
- Registró el checklist casi todos los días; el cumplimiento del plan subió en las últimas semanas.
- Entrena tres veces por semana con pocas sesiones perdidas y subió las cargas en los ejercicios principales.
- En el cuestionario reporta más energía en la tarde y mejor calidad de sueño.

## Para revisar en consulta
- Los fines de semana baja el cumplimiento, sobre todo en la cena.
- La hidratación varía entre días; conviene reforzar la meta de 2,5 litros.
- Confirmar el examen de lípidos de enero para ver el efecto en el LDL.`;
export async function ai() {
  await loadClients();
  const list = await api(NUTRI, 'GET', `/clients/${ctx.c.carlos}/ai/summaries`);
  const items = list.items ?? list;
  if (items.length) return log('IA: ya había un borrador');
  const draft = await api(NUTRI, 'POST', `/clients/${ctx.c.carlos}/ai/progress-summary`, { days: 90 });
  const id = draft.id ?? draft.summary?.id;
  if (id) await api(NUTRI, 'PATCH', `/clients/${ctx.c.carlos}/ai/summaries/${id}`, { contentMd: AI_TEXT });
  log('IA: borrador de resumen de avance de Carlos (proveedor de pruebas)');
}

export async function privacy() {
  await loadClients();
  const mine = await api(CLIENT, 'GET', '/portal/privacy/requests');
  const list = mine.items ?? mine;
  if (!list.some((r) => r.requestType === 'rectification')) {
    await api(CLIENT, 'POST', '/portal/privacy/requests', { requestType: 'rectification', details: 'Mi teléfono cambió: el nuevo es 8812-4471. También quisiera agregar a mi hermana como contacto de emergencia.' });
  }
  const maria = await api(PORTAL.maria, 'GET', '/portal/privacy/requests');
  if (!(maria.items ?? maria).length) await api(PORTAL.maria, 'POST', '/portal/privacy/requests', { requestType: 'access', details: 'Quisiera una copia de mis mediciones para llevarla a mi médica.' });
  const open = await api(OWNER, 'GET', '/privacy/requests?state=open');
  const accessReq = (open.items ?? open).find((r) => r.requestType === 'access' && r.status === 'received');
  if (accessReq) await api(OWNER, 'PATCH', `/privacy/requests/${accessReq.id}`, { status: 'in_progress', resolutionNotes: 'Preparando la exportación de sus datos.' });
  log('datos del titular: 2 solicitudes abiertas (una en proceso)');
}

export async function guides() {
  const list = await api(NUTRI, 'GET', '/learning-resources');
  const items = list.items ?? list;
  const platform = items.filter((x) => x.isPlatform || x.code);
  if (!items.some((x) => !x.isPlatform && x.basedOnId)) {
    const base = platform.find((x) => x.category === 'portion_guide') ?? platform[0];
    const copy = await api(NUTRI, 'POST', `/learning-resources/${base.id}/copy`);
    await api(NUTRI, 'PUT', `/learning-resources/${copy.id}`, {
      category: copy.category, title: `${copy.title} (versión Brote)`, summary: 'Nuestra guía con ejemplos de comidas ticas: gallo pinto, casado y picadillos.', bodyMd: copy.bodyMd, isPublished: true, sortOrder: copy.sortOrder ?? 0,
    });
  }
  if (!items.some((x) => x.title === 'Cómo armar tu casado saludable')) {
    await api(NUTRI, 'POST', '/learning-resources', {
      category: 'general', title: 'Cómo armar tu casado saludable', summary: 'La mitad del plato con vegetales, un cuarto de proteína y un cuarto de harinas.', isPublished: true, sortOrder: 5,
      bodyMd: '## El plato ideal\nLlená la mitad del plato con ensalada o vegetales cocinados.\n\n## Proteína\nUn cuarto del plato: pollo, pescado, carne magra o huevo.\n\n## Harinas\nUn cuarto del plato: arroz, papa, plátano o tortilla. Los frijoles cuentan aquí.\n\n## Consejos\n- Pedí el plátano maduro asado, no frito.\n- Fresco natural sin azúcar o agua.\n- Si comés fuera, pedí la ensalada sin aderezo cremoso.',
    }, { allow: [400] });
  }
  log('guías: copia propia publicada y una guía nueva');
}

// -----------------------------------------------------------------------------
// Sitio público e interesados
// -----------------------------------------------------------------------------
export async function site() {
  await api(OWNER, 'PUT', '/site', {
    isPublished: true,
    headline: 'Nutrición y entrenamiento con seguimiento real, en Sabana Norte y en línea',
    about: 'En Clínica Brote acompañamos a cada persona con un plan alimenticio a su medida, rutinas de entrenamiento y seguimiento semana a semana desde el portal.\n\nNuestro equipo combina nutrición clínica y deportiva con entrenamiento personal: medimos tu avance con datos (peso, pliegues, InBody) y ajustamos el plan contigo. Sin dietas de moda: comida tica, porciones claras y hábitos que se quedan.',
    contactEmail: 'hola@brotenutricion.cr', contactPhone: '+506 2290 4455', whatsapp: '+506 8800 4455',
    address: 'Sabana Norte, 150 m norte del ICE, edificio Torre Verde, piso 2, San José',
    socialLinks: { instagram: 'https://instagram.com/brotenutricion.cr', facebook: 'https://facebook.com/brotenutricion.cr' },
    sections: ['services', 'contact_form'],
    seoTitle: 'Clínica Brote Nutrición · San José, Costa Rica',
    seoDescription: 'Nutricionistas y entrenadores en Sabana Norte. Planes alimenticios, rutinas y seguimiento desde tu celular.',
  });
  await loadServices();
  const leads = await api(OWNER, 'GET', '/leads?status=all');
  const existing = leads.items ?? leads;
  const want = [
    { fullName: 'Natalia Castro Pérez', email: 'natalia.castro@demo.test', phone: '8644-1290', message: 'Hola, quiero bajar unos 8 kg y no sé por dónde empezar. ¿Tienen citas los sábados?', serviceId: ctx.svc.inicial, final: 'convert', name: ['Natalia', 'Castro Pérez'] },
    { fullName: 'Mauricio Zúñiga', email: 'mauricio.zuniga@demo.test', phone: '8701-5532', message: 'Me interesa el entrenamiento personal para preparar una carrera de montaña.', serviceId: ctx.svc.evaluacion, final: 'contacted' },
    { fullName: 'Fabiola Rodríguez', email: 'fabiola.rodriguez@demo.test', message: '¿Atienden por videollamada? Vivo en Liberia.', serviceId: ctx.svc.online, final: 'contacted' },
    { fullName: 'Jorge Monge', phone: '8322-7715', message: 'Mi médico me recomendó ver a una nutricionista por el azúcar alta.', serviceId: ctx.svc.inicial, final: 'new' },
    { fullName: 'Adriana Villalobos', email: 'adriana.villalobos@demo.test', phone: '8455-0091', message: 'Quisiera información de precios para mi esposo y para mí.', serviceId: null, final: 'new' },
    { fullName: 'Prueba Prueba', email: 'prueba@demo.test', message: 'test', serviceId: null, final: 'discarded' },
  ];
  for (const w of want) {
    let lead = existing.find((x) => x.fullName === w.fullName);
    if (!lead) {
      const { final, name, ...body } = w;
      await publicApi('POST', '/public/leads', { ...body, consentContact: true, website: '' });
      const again = await api(OWNER, 'GET', '/leads?status=all');
      lead = (again.items ?? again).find((x) => x.fullName === w.fullName);
      await sleep(12_500); // 5 por minuto desde una misma dirección
    }
    if (!lead) continue;
    if (w.final === 'contacted' || w.final === 'discarded') {
      if (lead.status !== w.final) await api(OWNER, 'PATCH', `/leads/${lead.id}`, { status: w.final });
    } else if (w.final === 'convert' && lead.status !== 'converted') {
      await api(OWNER, 'POST', `/leads/${lead.id}/convert`, { firstName: w.name[0], lastName: w.name[1] });
    }
  }
  log('sitio público publicado y 6 interesados (2 nuevos, 2 contactados, 1 descartado, 1 ya es cliente)');
}

// -----------------------------------------------------------------------------
// Extras: cliente archivado, examen de laboratorio y reportes de InBody
// -----------------------------------------------------------------------------
export async function extras() {
  await loadClients();
  const ricardo = await api(OWNER, 'GET', `/clients/${ctx.c.ricardo}`);
  if (!ricardo.archivedAt) await api(OWNER, 'POST', `/clients/${ctx.c.ricardo}/archive`, {});
  const docs = await api(NUTRI, 'GET', `/clients/${ctx.c.carlos}/documents`);
  if (!(docs.items ?? docs).length) {
    await api(NUTRI, 'POST', `/clients/${ctx.c.carlos}/documents?category=lab_result&title=${encodeURIComponent('Perfil de lípidos y glicemia')}&documentDate=2026-08-10&fileName=examen-lipidos.pdf&notes=${encodeURIComponent('Examen de la empresa. LDL alto.')}`, undefined, {
      raw: readFileSync(join(IMG, 'examen-lipidos.pdf')), contentType: 'application/pdf',
    });
  }
  for (const [key, file, confirm] of [['carlos', 'inbody-carlos.csv', true], ['jose', 'inbody-jose.csv', false]]) {
    const list = await api(NUTRI, 'GET', `/clients/${ctx.c[key]}/device-reports`);
    if ((list.items ?? list).length) continue;
    const rep = await api(NUTRI, 'POST', `/clients/${ctx.c[key]}/device-reports?name=${file}`, undefined, { raw: readFileSync(join(IMG, file)), contentType: 'text/csv' });
    if (confirm && rep.extracted) {
      await api(NUTRI, 'POST', `/clients/${ctx.c[key]}/device-reports/${rep.id}/confirm`, { measuredAt: cr('2026-12-21', '17:40'), values: rep.extracted.values, notes: 'InBody 270 de la clínica.' });
    }
  }
  log('extras: Ricardo archivado, examen de laboratorio y 2 reportes de InBody (uno confirmado, otro por revisar)');
}
