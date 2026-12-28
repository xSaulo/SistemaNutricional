// Parte A de la demo: organización, equipo, servicios, clientes, expediente,
// mediciones, planes y rutinas. La corre seed-rich.mjs.
//
// Llena la organización demo con datos de muestra creíbles (es-CR) para
// enseñar el sistema. Usa la API para todo lo que la API puede hacer y SQL
// solo para la historia que no se puede fechar hacia atrás (marcas del
// checklist, entrenamientos, cuestionarios y mensajes viejos); después
// recalcula daily_adherence con el propio servicio de la API.
//
// Uso:  node demo/seed-rich.mjs            (todo)
//       node demo/seed-rich.mjs team site  (solo esas partes)
//
// Requiere la API en http://localhost:3000 y Postgres con sn_owner.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  api, ApiFailure, addDays, cr, day, DAYS, log, login, mailbox, mondayOf, PASSWORD, publicApi, q, rng, sessionOf, sleep, sql, sqlFile,
  startSmtp, stopSmtp, TODAY, waitForToken, weekday,
} from './lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const IMG = join(HERE, 'img');
const OWNER = 'duena@demo.test';
const NUTRI = 'nutri@demo.test';
const TRAINER = 'entrenador@demo.test';
const ASSISTANT = 'asistente@demo.test';
const CLIENT = 'cliente@demo.test';

const ORG_NAME = 'Clínica Brote Nutrición';
const problems = [];
const ctx = {}; // ids que se comparten entre partes

// -----------------------------------------------------------------------------
// Organización, marca y logo
// -----------------------------------------------------------------------------
async function org() {
  ctx.orgId = sql(`SELECT id FROM organizations WHERE slug = 'demo'`);
  sql(`UPDATE organizations SET name = ${q(ORG_NAME)}, timezone = 'America/Costa_Rica', updated_at = now() WHERE id = '${ctx.orgId}'`);
  await api(OWNER, 'PUT', '/branding', { displayName: ORG_NAME });
  const branding = await api(OWNER, 'GET', '/branding');
  if (!branding.logoUrl) {
    await api(OWNER, 'PUT', '/branding/logo', undefined, { raw: readFileSync(join(IMG, 'logo.png')), contentType: 'image/png' });
  }
  log('organización:', ORG_NAME);
}

// -----------------------------------------------------------------------------
// Textos de consentimiento (la organización no tenía ninguno publicado)
// -----------------------------------------------------------------------------
const CONSENT_TEXTS = {
  data_processing: [
    'Tratamiento de datos personales',
    'Autorizo a Clínica Brote Nutrición a recopilar y guardar mis datos personales (nombre, contacto, fecha de nacimiento) para brindarme el servicio de nutrición y entrenamiento, conforme a la Ley 8968 de Protección de la Persona frente al Tratamiento de sus Datos Personales. Puedo pedir acceso, rectificación o supresión en cualquier momento desde el portal.',
  ],
  sensitive_data: [
    'Datos de salud',
    'Autorizo el registro de mis datos de salud (condiciones, medicamentos, mediciones corporales y hábitos) con el único fin de elaborar y dar seguimiento a mi plan. Solo los ve el equipo que me atiende y no se comparten con terceros sin mi autorización expresa.',
  ],
  progress_photos: [
    'Fotos de progreso',
    'Autorizo que se tomen y guarden fotos de mi cuerpo para comparar mi avance. Las fotos se guardan sin ubicación ni datos del teléfono, solo las ve mi equipo de atención y puedo retirar este permiso cuando quiera.',
  ],
  ai_processing: [
    'Apoyo con inteligencia artificial',
    'Autorizo que un resumen de mi avance, sin mi nombre ni fechas, se procese con una herramienta de inteligencia artificial para ayudar a mi profesional a preparar un borrador. El profesional revisa y corrige todo antes de usarlo.',
  ],
  communications: [
    'Recordatorios y mensajes',
    'Acepto recibir recordatorios de mi plan, mis citas y mi cuestionario semanal por notificación, correo o en la bandeja del portal. Puedo cambiar mis preferencias desde el portal en cualquier momento.',
  ],
  terms: [
    'Condiciones del servicio',
    'Las citas se cancelan con al menos 24 horas de anticipación desde el portal. El plan alimenticio y la rutina son personales y no sustituyen la atención médica. Los pagos se hacen por SINPE Móvil o transferencia.',
  ],
};
async function consentDocs() {
  const docs = await api(OWNER, 'GET', '/consent-documents');
  ctx.consentDocs = {};
  for (const [kind, [title, body]] of Object.entries(CONSENT_TEXTS)) {
    let doc = docs.find((d) => d.kind === kind && d.publishedAt);
    if (!doc) {
      doc = docs.find((d) => d.kind === kind) ?? (await api(OWNER, 'POST', '/consent-documents', { kind, title, bodyMd: body, effectiveFrom: '2026-07-01' }));
      if (!doc.publishedAt) doc = await api(OWNER, 'POST', `/consent-documents/${doc.id}/publish`);
    }
    ctx.consentDocs[kind] = doc.id;
  }
  log('consentimientos publicados:', Object.keys(ctx.consentDocs).length);
}

// -----------------------------------------------------------------------------
// Campos propios
// -----------------------------------------------------------------------------
async function customFields() {
  const existing = await api(OWNER, 'GET', '/custom-fields');
  const want = [
    { entity: 'client', key: 'como_nos_conocio', label: '¿Cómo nos conoció?', fieldType: 'select', options: ['Instagram', 'Recomendación', 'Google', 'Sitio web', 'Empresa / convenio'], section: 'Datos generales', sortOrder: 1 },
    { entity: 'client', key: 'seguro_medico', label: 'Seguro médico', fieldType: 'select', options: ['CCSS', 'INS', 'Privado', 'Ninguno'], section: 'Datos generales', sortOrder: 2 },
    { entity: 'client_intake', key: 'horario_trabajo', label: 'Horario de trabajo', fieldType: 'text', section: 'Rutina diaria', sortOrder: 1 },
    { entity: 'consultation', key: 'pasos_diarios', label: 'Pasos diarios promedio', fieldType: 'number', unit: 'pasos', sortOrder: 1 },
  ];
  for (const f of want) {
    if (!existing.some((e) => e.key === f.key && e.entity === f.entity)) await api(OWNER, 'POST', '/custom-fields', f);
  }
  log('campos propios:', want.length);
}

// -----------------------------------------------------------------------------
// Equipo: entrenador y asistente por invitación (el enlace sale del buzón)
// -----------------------------------------------------------------------------
async function team() {
  const roles = await api(OWNER, 'GET', '/roles');
  const roleId = (key) => roles.find((r) => r.key === key).id;
  const people = [
    { email: TRAINER, firstName: 'Diego', lastName: 'Vargas', roleKey: 'trainer', specialtyCode: 'training', professionalTitle: 'Entrenador personal certificado (NSCA-CPT)', licenseNumber: 'CPT-118204' },
    { email: ASSISTANT, firstName: 'Sofía', lastName: 'Jiménez', roleKey: 'assistant', specialtyCode: null, professionalTitle: 'Recepción y agenda' },
  ];
  for (const p of people) {
    let members = await api(OWNER, 'GET', '/members');
    let m = members.find((x) => x.email === p.email);
    if (!m || m.status === 'invited') {
      const since = Date.now();
      if (!m) {
        await api(OWNER, 'POST', '/members/invitations', {
          email: p.email, firstName: p.firstName, lastName: p.lastName, roleId: roleId(p.roleKey), specialtyCode: p.specialtyCode, professionalTitle: p.professionalTitle,
        });
      } else {
        await api(OWNER, 'POST', `/members/${m.id}/resend-invitation`);
      }
      const token = await waitForToken(p.email, since);
      await publicApi('POST', '/auth/accept-invitation', { token, password: PASSWORD });
      members = await api(OWNER, 'GET', '/members');
      m = members.find((x) => x.email === p.email);
    }
    if (p.licenseNumber && m.licenseNumber !== p.licenseNumber) await api(OWNER, 'PATCH', `/members/${m.id}`, { licenseNumber: p.licenseNumber });
  }
  const members = await api(OWNER, 'GET', '/members');
  const nutri = members.find((x) => x.email === NUTRI);
  if (!nutri.professionalTitle) {
    await api(OWNER, 'PATCH', `/members/${nutri.id}`, { professionalTitle: 'Nutricionista clínica y deportiva', licenseNumber: 'CPN-3172', specialtyCode: 'nutrition' });
  }
  const owner = members.find((x) => x.email === OWNER);
  if (!owner.professionalTitle) await api(OWNER, 'PATCH', `/members/${owner.id}`, { professionalTitle: 'Directora y nutricionista', licenseNumber: 'CPN-2240', specialtyCode: 'nutrition' });
  ctx.m = Object.fromEntries(members.map((x) => [x.email, x.id]));
  ctx.u = Object.fromEntries(members.map((x) => [x.email, x.userId]));
  log('equipo:', members.map((x) => `${x.firstName} ${x.lastName} (${x.role.key}, ${x.status})`).join(', '));
}

async function loadTeam() {
  if (ctx.m) return;
  const members = await api(OWNER, 'GET', '/members');
  ctx.m = Object.fromEntries(members.map((x) => [x.email, x.id]));
  ctx.u = Object.fromEntries(members.map((x) => [x.email, x.userId]));
}

// -----------------------------------------------------------------------------
// Servicios y horarios
// -----------------------------------------------------------------------------
const SERVICES = [
  { key: 'inicial', name: 'Consulta inicial', description: 'Historia clínica, mediciones completas y objetivos. Incluye el primer plan alimenticio.', specialtyCode: 'nutrition', durationMin: 60, price: 25000, sortOrder: 1 },
  { key: 'control', name: 'Control nutricional', description: 'Seguimiento cada 2 a 4 semanas: mediciones, ajustes del plan y revisión del cuestionario.', specialtyCode: 'nutrition', durationMin: 45, price: 18000, sortOrder: 2 },
  { key: 'evaluacion', name: 'Evaluación física', description: 'Pruebas de fuerza, movilidad y composición corporal para armar tu rutina.', specialtyCode: 'training', durationMin: 60, price: 20000, sortOrder: 3 },
  { key: 'entreno', name: 'Sesión de entrenamiento', description: 'Entrenamiento personalizado uno a uno en el gimnasio de la clínica.', specialtyCode: 'training', durationMin: 60, price: 15000, sortOrder: 4 },
  { key: 'online', name: 'Control en línea', description: 'Videollamada de seguimiento para quienes no pueden venir a la clínica.', specialtyCode: 'nutrition', durationMin: 30, price: 14000, sortOrder: 5 },
];
async function services() {
  const list = await api(OWNER, 'GET', '/services');
  ctx.svc = {};
  for (const s of SERVICES) {
    const { key, ...body } = s;
    let found = list.find((x) => x.name === s.name);
    if (!found) found = await api(OWNER, 'POST', '/services', { ...body, currency: 'CRC', isVisible: true });
    ctx.svc[key] = found.id;
  }
  log('servicios:', SERVICES.length);
}
async function loadServices() {
  if (ctx.svc) return;
  const list = await api(OWNER, 'GET', '/services');
  ctx.svc = Object.fromEntries(SERVICES.map((s) => [s.key, list.find((x) => x.name === s.name)?.id]));
}

async function availability() {
  await loadTeam();
  const weekdays = (start, end, slot) => [1, 2, 3, 4, 5].map((d) => ({ dayOfWeek: d, startTime: start, endTime: end, slotMinutes: slot }));
  await api(OWNER, 'PUT', `/appointments/availability/${ctx.m[NUTRI]}`, {
    appointmentMinutes: 45, lunch: { startTime: '12:00', endTime: '13:00' }, windows: weekdays('08:00', '17:00', 45),
  });
  await api(OWNER, 'PUT', `/appointments/availability/${ctx.m[TRAINER]}`, {
    appointmentMinutes: 60, lunch: { startTime: '12:00', endTime: '13:00' },
    windows: [...weekdays('06:00', '18:00', 60), { dayOfWeek: 6, startTime: '07:00', endTime: '12:00', slotMinutes: 60 }],
  });
  await api(OWNER, 'PUT', `/appointments/availability/${ctx.m[OWNER]}`, {
    appointmentMinutes: 60, lunch: { startTime: '12:30', endTime: '13:30' },
    windows: [2, 4].map((d) => ({ dayOfWeek: d, startTime: '09:00', endTime: '16:00', slotMinutes: 60 })),
  });
  log('horarios: Laura L-V 8-17 (45 min), Diego L-V 6-18 y sábado 7-12 (60 min), Ana martes y jueves');
}

// -----------------------------------------------------------------------------
// Clientes
// -----------------------------------------------------------------------------
// care: n = Laura, d = Diego, a = Ana. stage dice hasta dónde llega su arranque.
const CLIENTS = [
  { key: 'carlos', firstName: 'Carlos', lastName: 'Rojas', email: CLIENT, sex: 'male', birthDate: '1988-04-12', phone: '8812-4471', city: 'San José, Sabana Norte', occupation: 'Ingeniero de software', nationalId: '112340567', care: ['n', 'd'], status: 'active', tags: ['Recomposición', 'Programa integral'], cf: { como_nos_conocio: 'Instagram', seguro_medico: 'CCSS' }, emergency: { name: 'Mariela Rojas', phone: '8890-1123', relationship: 'Hermana' }, stage: 'full' },
  { key: 'maria', firstName: 'María Fernanda', lastName: 'Solano', email: 'mariafer.solano@demo.test', sex: 'female', birthDate: '1992-09-03', phone: '8703-2219', city: 'Heredia, San Pablo', occupation: 'Docente de primaria', nationalId: '401230987', care: ['n'], status: 'active', tags: ['Bajar grasa'], cf: { como_nos_conocio: 'Recomendación', seguro_medico: 'CCSS' }, stage: 'plan', portal: true, adherenceDays: 30 },
  { key: 'jose', firstName: 'José Pablo', lastName: 'Araya', email: 'josepablo.araya@demo.test', sex: 'male', birthDate: '1985-01-22', phone: '8355-9012', city: 'Cartago, Tres Ríos', occupation: 'Contador', care: ['d', 'n'], status: 'active', tags: ['Masa muscular'], cf: { como_nos_conocio: 'Google', seguro_medico: 'INS' }, stage: 'plan+routine', portal: true, adherenceDays: 30 },
  { key: 'valeria', firstName: 'Valeria', lastName: 'Chaves', email: 'valeria.chaves@demo.test', sex: 'female', birthDate: '1996-06-15', phone: '8620-7745', city: 'Alajuela, centro', occupation: 'Fisioterapeuta', care: ['n', 'd'], status: 'active', tags: ['Corredora', 'Rendimiento'], cf: { como_nos_conocio: 'Instagram', seguro_medico: 'Privado' }, stage: 'plan+routine', adherenceDays: 21 },
  { key: 'andres', firstName: 'Andrés', lastName: 'Quesada', email: 'andres.quesada@demo.test', sex: 'male', birthDate: '1979-11-30', phone: '8471-3366', city: 'Escazú, San Rafael', occupation: 'Administrador de empresas', care: ['n'], status: 'active', tags: ['Diabetes tipo 2'], cf: { como_nos_conocio: 'Recomendación', seguro_medico: 'Privado' }, stage: 'draft' },
  { key: 'gabriela', firstName: 'Gabriela', lastName: 'Méndez', email: 'gabriela.mendez@demo.test', sex: 'female', birthDate: '1990-03-08', phone: '8995-1478', city: 'Curridabat', occupation: 'Diseñadora gráfica', care: ['n'], status: 'active', tags: ['Mantener peso'], cf: { como_nos_conocio: 'Sitio web' }, stage: 'intake' },
  { key: 'daniel', firstName: 'Daniel', lastName: 'Herrera', email: 'daniel.herrera@demo.test', sex: 'male', birthDate: '2001-07-19', phone: '8740-5521', city: 'Santa Ana, Pozos', occupation: 'Estudiante universitario', care: ['d'], status: 'active', tags: ['Subir de peso'], cf: { como_nos_conocio: 'Instagram' }, stage: 'intake' },
  { key: 'lucia', firstName: 'Lucía', lastName: 'Campos', email: 'lucia.campos@demo.test', sex: 'female', birthDate: '1983-12-02', phone: '8310-6684', city: 'Tibás', occupation: 'Abogada', care: ['n'], status: 'prospect', tags: [], cf: { como_nos_conocio: 'Google' }, stage: 'none' },
  { key: 'esteban', firstName: 'Esteban', lastName: 'Brenes', email: 'esteban.brenes@demo.test', sex: 'male', birthDate: '1975-05-27', phone: '8823-4590', city: 'Moravia', occupation: 'Chofer de transporte', care: ['n'], status: 'paused', tags: ['Hipertensión'], cf: { seguro_medico: 'CCSS' }, stage: 'measured' },
  { key: 'paola', firstName: 'Paola', lastName: 'Ureña', email: 'paola.urena@demo.test', sex: 'female', birthDate: '1994-10-11', phone: '8569-2230', city: 'Grecia', occupation: 'Odontóloga', care: ['n', 'd'], status: 'active', tags: ['Masa muscular'], cf: { como_nos_conocio: 'Recomendación', seguro_medico: 'Privado' }, stage: 'measured' },
  { key: 'kevin', firstName: 'Kevin', lastName: 'Salas', email: 'kevin.salas@demo.test', sex: 'male', birthDate: '1999-02-14', phone: '8412-8873', city: 'Desamparados', occupation: 'Futbolista aficionado y bodeguero', care: ['d', 'n'], status: 'active', tags: ['Fútbol', 'Rendimiento'], cf: { como_nos_conocio: 'Empresa / convenio' }, stage: 'routine', adherenceDays: 14 },
  { key: 'ricardo', firstName: 'Ricardo', lastName: 'Alfaro', email: 'ricardo.alfaro@demo.test', sex: 'male', birthDate: '1968-08-05', phone: '8277-3310', city: 'Heredia, Barva', occupation: 'Pensionado', care: ['n'], status: 'active', tags: [], cf: { seguro_medico: 'CCSS' }, stage: 'archived' },
];

async function clients() {
  await loadTeam();
  const careOf = { n: ctx.m[NUTRI], d: ctx.m[TRAINER], a: ctx.m[OWNER] };
  const all = await api(OWNER, 'GET', '/clients?status=all&limit=100');
  ctx.c = {};
  for (const c of CLIENTS) {
    let found = all.items.find((x) => x.email === c.email);
    const body = {
      firstName: c.firstName, lastName: c.lastName, birthDate: c.birthDate, sex: c.sex, email: c.email, phone: c.phone, city: c.city,
      occupation: c.occupation, nationalId: c.nationalId ?? null, emergencyContact: c.emergency ?? null, tags: c.tags, customFields: c.cf,
      status: c.status === 'archived' ? 'active' : c.status, primaryMembershipId: careOf[c.care[0]],
    };
    if (!found) found = await api(OWNER, 'POST', '/clients', body);
    else if (found.status !== 'archived') await api(OWNER, 'PATCH', `/clients/${found.id}`, body);
    const detail = await api(OWNER, 'GET', `/clients/${found.id}`);
    for (const k of c.care) {
      if (!detail.careTeam.some((t) => t.membershipId === careOf[k])) await api(OWNER, 'POST', `/clients/${found.id}/care-team`, { membershipId: careOf[k] });
    }
    ctx.c[c.key] = found.id;
  }
  log('clientes:', Object.keys(ctx.c).length);
}
async function loadClients() {
  if (ctx.c) return;
  const all = await api(OWNER, 'GET', '/clients?status=all&limit=100');
  ctx.c = Object.fromEntries(CLIENTS.map((c) => [c.key, all.items.find((x) => x.email === c.email)?.id]));
}
const has = (stage, ...stages) => stages.includes(stage);
const STAGE_ORDER = ['none', 'consent', 'intake', 'measured', 'draft', 'plan', 'routine', 'plan+routine', 'full', 'archived'];
const atLeast = (stage, min) => {
  if (stage === 'archived') return ['consent', 'intake', 'measured'].includes(min) || min === 'none';
  if (stage === 'routine') return ['none', 'consent', 'intake', 'measured', 'routine'].includes(min);
  return STAGE_ORDER.indexOf(stage) >= STAGE_ORDER.indexOf(min);
};

// -----------------------------------------------------------------------------
// Expediente: consentimientos, objetivos y hábitos, condiciones, medicamentos
// -----------------------------------------------------------------------------
const INTAKE = {
  carlos: {
    goals: ['fat_loss', 'muscle_gain', 'health'], activityLevel: 'moderate', sleepHours: 6.5, stressLevel: 7, smoking: 'no', alcohol: 'occasional', mealsPerDay: 5, waterIntakeL: 1.5,
    goalNotes: 'Quiere bajar a 82 kg antes de abril, verse mejor en la playa y mejorar el colesterol que le salió alto en la empresa.',
    foodPreferences: 'Le encanta el gallo pinto y el casado. No le gusta el hígado ni la remolacha. Toma café negro dos veces al día. Almuerza en la oficina dos veces por semana.',
    observations: 'Trabaja sentado 9 horas; picotea galletas en la tarde. Cena tarde (8:30 p. m.) por el tráfico. Motivado, buena disposición para entrenar 3 veces por semana.',
    customFields: { horario_trabajo: 'Lunes a viernes de 8:00 a 17:00 (híbrido)' },
  },
  maria: { goals: ['fat_loss', 'health'], activityLevel: 'light', sleepHours: 7, stressLevel: 6, smoking: 'no', alcohol: 'no', mealsPerDay: 4, waterIntakeL: 1.2, goalNotes: 'Bajar 6 kg después del embarazo de su segundo hijo.', foodPreferences: 'Vegetales sí, pescado no tanto. Prefiere recetas rápidas.', customFields: { horario_trabajo: '7:00 a 14:30' } },
  jose: { goals: ['muscle_gain', 'performance'], activityLevel: 'active', sleepHours: 7.5, stressLevel: 4, smoking: 'no', alcohol: 'occasional', mealsPerDay: 5, waterIntakeL: 2.5, goalNotes: 'Ganar 4 kg de masa muscular sin subir mucho de grasa.', foodPreferences: 'Come de todo; le cuesta desayunar temprano.' },
  valeria: { goals: ['performance', 'maintenance'], activityLevel: 'very_active', sleepHours: 7, stressLevel: 5, smoking: 'no', alcohol: 'occasional', mealsPerDay: 5, waterIntakeL: 2.8, goalNotes: 'Prepararse para la media maratón de San José en marzo.', foodPreferences: 'Vegetariana flexible (come huevo y lácteos, pescado una vez por semana).' },
  andres: { goals: ['medical', 'fat_loss'], activityLevel: 'sedentary', sleepHours: 6, stressLevel: 8, smoking: 'no', alcohol: 'frequent', mealsPerDay: 3, waterIntakeL: 1, goalNotes: 'Controlar la glicemia y bajar la hemoglobina glicosilada (HbA1c 7,4 %).', foodPreferences: 'Mucho pan y gaseosa; dispuesto a cambiar.' },
  gabriela: { goals: ['maintenance'], sleepHours: 7, stressLevel: 5, smoking: 'no', alcohol: 'occasional', mealsPerDay: 4, goalNotes: 'Comer más ordenado sin dietas estrictas.' },
  esteban: { goals: ['health', 'fat_loss'], activityLevel: 'sedentary', sleepHours: 5.5, stressLevel: 7, smoking: 'occasional', alcohol: 'occasional', mealsPerDay: 3, waterIntakeL: 1, goalNotes: 'Bajar la presión arterial y la panza.', foodPreferences: 'Come en la calle por el trabajo.' },
  daniel: { goals: ['weight_gain', 'muscle_gain'], activityLevel: 'moderate', sleepHours: 7, stressLevel: 4, smoking: 'no', alcohol: 'occasional', mealsPerDay: 3, waterIntakeL: 1.5, goalNotes: 'Subir 5 kg; le cuesta comer suficiente entre clases.', foodPreferences: 'Come mucho en la cafetería de la U; casi no desayuna.' },
  paola: { goals: ['muscle_gain'], activityLevel: 'moderate', sleepHours: 7, stressLevel: 5, smoking: 'no', alcohol: 'occasional', mealsPerDay: 4, waterIntakeL: 2, goalNotes: 'Tonificar y ganar fuerza.', foodPreferences: 'Intolerante a la lactosa.' },
  kevin: { goals: ['performance'], activityLevel: 'very_active', sleepHours: 8, stressLevel: 3, smoking: 'no', alcohol: 'occasional', mealsPerDay: 4, waterIntakeL: 3, goalNotes: 'Mejorar velocidad y resistencia para el torneo de liga en febrero.' },
  ricardo: { goals: ['health'], activityLevel: 'light', sleepHours: 7, stressLevel: 3, smoking: 'no', alcohol: 'no', mealsPerDay: 3, goalNotes: 'Cuidar el colesterol.' },
};

async function records() {
  await loadClients();
  if (!ctx.consentDocs) await consentDocs();
  const archived = new Set((await api(OWNER, 'GET', '/clients?status=archived&limit=100')).items.map((x) => x.id));
  for (const c of CLIENTS) {
    const id = ctx.c[c.key];
    if (!atLeast(c.stage, 'consent') || archived.has(id)) continue;
    // Consentimientos: los básicos para todos los que arrancaron; Carlos todos.
    const kinds =
      c.key === 'carlos' ? Object.keys(CONSENT_TEXTS) : c.stage === 'consent' ? ['data_processing'] : ['data_processing', 'sensitive_data', 'communications', 'terms', ...(c.portal ? ['progress_photos'] : [])];
    const state = await api(OWNER, 'GET', `/clients/${id}/consents`);
    for (const kind of kinds) {
      if (state.current?.[kind]?.granted) continue;
      await api(c.care.includes('n') ? NUTRI : OWNER, 'POST', `/clients/${id}/consents`, { consentDocumentId: ctx.consentDocs[kind], granted: true, method: 'in_person' }, { allow: [409] });
    }
    if (!atLeast(c.stage, 'intake') || !INTAKE[c.key]) continue;
    const intake = INTAKE[c.key];
    await api(OWNER, 'PUT', `/clients/${id}/intake`, intake);
  }
  // Carlos: condiciones y medicamentos
  const carlos = ctx.c.carlos;
  const conditions = await api(NUTRI, 'GET', `/clients/${carlos}/conditions`);
  const wantConds = [
    { kind: 'disease', name: 'Dislipidemia (colesterol LDL alto)', severity: 'mild', details: 'LDL 162 mg/dL en examen de la empresa (agosto 2026).', onsetDate: '2026-08-10' },
    { kind: 'intolerance', name: 'Intolerancia leve a la lactosa', severity: 'mild', details: 'Tolera yogur y quesos frescos; la leche entera le cae pesada.' },
    { kind: 'family_history', name: 'Diabetes tipo 2', relationship: 'Padre', details: 'Diagnosticado a los 55 años.' },
    { kind: 'injury', name: 'Tendinitis en hombro derecho', severity: 'mild', details: 'Molestia al hacer press por encima de la cabeza; ya resuelta con fisioterapia.', onsetDate: '2025-03-01', resolvedAt: '2025-06-15', isActive: false },
  ];
  for (const w of wantConds) if (!conditions.some((x) => x.name === w.name)) await api(NUTRI, 'POST', `/clients/${carlos}/conditions`, w);
  const meds = await api(NUTRI, 'GET', `/clients/${carlos}/medications`);
  const wantMeds = [
    { kind: 'supplement', name: 'Omega 3', dose: '1 cápsula de 1000 mg', frequency: 'Diario con el almuerzo', reason: 'Apoyo para el perfil de lípidos', startedOn: '2026-09-01' },
    { kind: 'supplement', name: 'Proteína de suero (whey)', dose: '1 medida (30 g)', frequency: 'Después de entrenar', reason: 'Completar la proteína del día', startedOn: '2026-10-12' },
    { kind: 'medication', name: 'Loratadina', dose: '10 mg', frequency: 'Solo en época de alergias', reason: 'Rinitis alérgica' },
  ];
  for (const w of wantMeds) if (!meds.some((x) => x.name === w.name)) await api(NUTRI, 'POST', `/clients/${carlos}/medications`, w);
  // Otros con alguna condición
  const extra = [
    ['andres', { kind: 'disease', name: 'Diabetes mellitus tipo 2', severity: 'moderate', details: 'HbA1c 7,4 % (noviembre 2026). Control con medicina interna.', onsetDate: '2023-05-01' }],
    ['esteban', { kind: 'disease', name: 'Hipertensión arterial', severity: 'moderate', details: 'Toma losartán. PA en consulta 142/91.' }],
    ['paola', { kind: 'intolerance', name: 'Intolerancia a la lactosa', severity: 'moderate' }],
    ['valeria', { kind: 'restriction', name: 'Dieta ovolactovegetariana', details: 'Pescado una vez por semana.' }],
    ['maria', { kind: 'food_allergy', name: 'Alergia al maní', severity: 'severe', details: 'Lleva antihistamínico. Evitar mantequilla de maní.' }],
  ];
  for (const [k, cond] of extra) {
    const id = ctx.c[k];
    const list = await api(OWNER, 'GET', `/clients/${id}/conditions`);
    if (!list.some((x) => x.name === cond.name)) await api(OWNER, 'POST', `/clients/${id}/conditions`, cond);
  }
  const am = await api(OWNER, 'GET', `/clients/${ctx.c.andres}/medications`);
  if (!am.some((x) => x.name === 'Metformina')) await api(OWNER, 'POST', `/clients/${ctx.c.andres}/medications`, { kind: 'medication', name: 'Metformina', dose: '850 mg', frequency: 'Dos veces al día', reason: 'Diabetes tipo 2', startedOn: '2023-05-10' });
  const em = await api(OWNER, 'GET', `/clients/${ctx.c.esteban}/medications`);
  if (!em.some((x) => x.name === 'Losartán')) await api(OWNER, 'POST', `/clients/${ctx.c.esteban}/medications`, { kind: 'medication', name: 'Losartán', dose: '50 mg', frequency: 'Diario en la mañana', reason: 'Hipertensión' });
  log('expediente: consentimientos, objetivos, condiciones y medicamentos');
}

// -----------------------------------------------------------------------------
// Consultas
// -----------------------------------------------------------------------------
async function consultations() {
  await loadClients();
  const carlosConsults = [
    { consultationType: 'initial', occurredAt: cr('2026-08-31', '17:00'), durationMin: 60, reason: 'Bajar grasa y mejorar el colesterol', notes: 'Llega referido por Instagram. Peso 92,4 kg, cintura 101 cm. Refiere cansancio en la tarde y antojos de dulce después del almuerzo. Hace caminatas los fines de semana.', assessment: 'Sobrepeso con obesidad abdominal (ICT 0,57). Dislipidemia leve. Ingesta alta de harinas refinadas y bebidas azucaradas.', planNotes: 'Plan de 2 000 kcal con 5 tiempos. Cambiar gaseosa por agua con limón. Empezar a caminar 30 min 3 veces por semana.', nextVisitOn: '2026-09-28', customFields: { pasos_diarios: 4200 } },
    { consultationType: 'follow_up', occurredAt: cr('2026-10-12', '17:00'), durationMin: 45, reason: 'Control mensual', notes: 'Bajó 3,8 kg. Cumple bien entre semana; los sábados se le complica. Pidió agregar entrenamiento de fuerza.', assessment: 'Buena respuesta. Se refiere a Diego para evaluación física y rutina.', planNotes: 'Mantener el plan, agregar proteína de suero después de entrenar. Evaluación física con Diego.', nextVisitOn: '2026-11-09', customFields: { pasos_diarios: 6800 } },
    { consultationType: 'control', occurredAt: cr('2026-11-09', '17:00'), durationMin: 45, reason: 'Control y ajuste del plan', notes: 'Peso 87,2 kg. Entrena 3 veces por semana con Diego. Duerme mejor. Se publica plan fase 2.', assessment: 'Pérdida de grasa con buena conservación de masa magra.', planNotes: 'Plan fase 2 con más proteína (150 g). Programar cuestionario semanal los domingos.', nextVisitOn: '2026-12-07', customFields: { pasos_diarios: 8100 } },
    { consultationType: 'control', occurredAt: cr('2026-12-07', '17:00'), durationMin: 45, reason: 'Control antes de fiestas', notes: 'Peso 85,3 kg. Preocupado por las fiestas de fin de año. Se repasan estrategias para tamales y comidas familiares.', assessment: 'Sigue bajando a buen ritmo (0,5 kg/semana). LDL de control pendiente.', planNotes: 'Mantener plan. Examen de lípidos en enero. Próximo control 4 de enero.', nextVisitOn: '2027-01-04', customFields: { pasos_diarios: 8900 } },
  ];
  ctx.consults = {};
  const existing = await api(NUTRI, 'GET', `/clients/${ctx.c.carlos}/consultations?limit=50`);
  for (const cons of carlosConsults) {
    let found = existing.items.find((x) => x.occurredAt.slice(0, 10) === cons.occurredAt.slice(0, 10));
    if (!found) {
      found = await api(NUTRI, 'POST', `/clients/${ctx.c.carlos}/consultations`, cons);
      await api(NUTRI, 'POST', `/clients/${ctx.c.carlos}/consultations/${found.id}/close`, {}, { allow: [409] });
    }
    ctx.consults[cons.occurredAt.slice(0, 10)] = found.id;
  }
  const others = {
    maria: ['2026-11-23', 'Bajar de peso después del embarazo'],
    jose: ['2026-11-16', 'Ganar masa muscular'],
    valeria: ['2026-11-30', 'Nutrición para media maratón'],
    andres: ['2026-12-14', 'Control de diabetes tipo 2'],
    esteban: ['2026-10-05', 'Hipertensión y sobrepeso'],
    paola: ['2026-12-18', 'Ganar masa muscular'],
    kevin: ['2026-12-07', 'Evaluación inicial de rendimiento'],
    ricardo: ['2026-06-10', 'Colesterol'],
  };
  for (const [k, [date, reason]] of Object.entries(others)) {
    const c = CLIENTS.find((x) => x.key === k);
    const who = c.care[0] === 'd' ? TRAINER : NUTRI;
    const list = await api(OWNER, 'GET', `/clients/${ctx.c[k]}/consultations?limit=50`);
    if (list.items.length) continue;
    const cons = await api(who === TRAINER ? OWNER : NUTRI, 'POST', `/clients/${ctx.c[k]}/consultations`, {
      consultationType: 'initial', occurredAt: cr(date, '10:00'), durationMin: 60, reason,
      notes: 'Primera consulta: historia clínica, hábitos y objetivos.', assessment: 'Se establecen metas a 12 semanas.', planNotes: 'Mediciones de control cada 2 a 4 semanas.',
    });
    await api(who === TRAINER ? OWNER : NUTRI, 'POST', `/clients/${ctx.c[k]}/consultations/${cons.id}/close`, {}, { allow: [409, 403] });
  }
  log('consultas: 4 de Carlos y la primera de otros 8');
}

// -----------------------------------------------------------------------------
// Mediciones
// -----------------------------------------------------------------------------
function series(from, to, n, jitter, r) {
  return Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 1 : i / (n - 1);
    const ease = 1 - Math.pow(1 - t, 1.4);
    return Math.round((from + (to - from) * ease + (i && i < n - 1 ? (r() - 0.5) * jitter : 0)) * 10) / 10;
  });
}
function measurementPlan(key, dates, s) {
  const r = rng(`med-${key}`);
  const n = dates.length;
  const cols = Object.fromEntries(Object.entries(s).map(([code, v]) => [code, Array.isArray(v) ? series(v[0], v[1], n, v[2] ?? 0.4, r) : Array(n).fill(v)]));
  return dates.map((date, i) => ({ date, values: Object.fromEntries(Object.entries(cols).map(([code, arr]) => [code, arr[i]])) }));
}
async function measurements() {
  await loadClients();
  const biweekly = (start, count) => Array.from({ length: count }, (_, i) => addDays(start, 14 * i));
  const plans = {
    carlos: measurementPlan('carlos', biweekly('2026-08-31', 9), {
      weight: [92.4, 84.1, 0.5], height: 176, waist: [101, 91.5, 0.6], hip: [106, 100.5, 0.4], abdomen: [104, 93, 0.6], neck: [41, 39.2, 0.2], chest: [108, 104, 0.4],
      arm_relaxed: [34.5, 34, 0.3], arm_flexed: [36, 37.2, 0.3], thigh: [60, 57, 0.4], calf: [39, 38.6, 0.2],
      triceps_skinfold: [18, 11.5, 0.6], biceps_skinfold: [10, 6.5, 0.4], subscapular_skinfold: [24, 15.5, 0.8], suprailiac_skinfold: [27, 17, 0.8], abdominal_skinfold: [32, 20, 1],
      resting_heart_rate: [78, 66, 2], systolic_bp: [132, 121, 3], diastolic_bp: [86, 78, 2],
    }),
    maria: measurementPlan('maria', biweekly('2026-11-23', 3), { weight: [71.8, 69.9], height: 161, waist: [86, 82.5], hip: [104, 102], triceps_skinfold: [26, 23.5], biceps_skinfold: [15, 13], subscapular_skinfold: [22, 20], suprailiac_skinfold: [24, 21.5] }),
    jose: measurementPlan('jose', biweekly('2026-11-16', 3), { weight: [74.2, 76.1], height: 180, waist: [81, 81.5], arm_flexed: [34, 35.4], triceps_skinfold: [9, 9.2], biceps_skinfold: [5, 5.1], subscapular_skinfold: [11, 11.3], suprailiac_skinfold: [12, 12.2] }),
    valeria: measurementPlan('valeria', biweekly('2026-11-30', 2), { weight: [58.6, 58.1], height: 165, waist: [68, 67.5], hip: [93, 92.5], triceps_skinfold: [15, 14], biceps_skinfold: [8, 7.5], subscapular_skinfold: [11, 10.5], suprailiac_skinfold: [12, 11] }),
    andres: measurementPlan('andres', ['2026-12-14'], { weight: [98.5, 98.5], height: 172, waist: [112, 112], hip: [109, 109], systolic_bp: [138, 138], diastolic_bp: [88, 88] }),
    esteban: measurementPlan('esteban', ['2026-10-05', '2026-10-26'], { weight: [94, 92.6], height: 170, waist: [108, 106], hip: [105, 104], systolic_bp: [142, 136], diastolic_bp: [91, 88] }),
    kevin: measurementPlan('kevin', ['2026-12-07', '2026-12-21'], { weight: [70.4, 70.9], height: 174, waist: [76, 75.5], thigh: [56, 56.8], resting_heart_rate: [58, 55] }),
    ricardo: measurementPlan('ricardo', ['2026-06-10', '2026-07-08'], { weight: [80.2, 79.1], height: 168, waist: [96, 94.5] }),
  };
  if (!ctx.consults) {
    const list = await api(NUTRI, 'GET', `/clients/${ctx.c.carlos}/consultations?limit=50`);
    ctx.consults = Object.fromEntries(list.items.map((x) => [x.occurredAt.slice(0, 10), x.id]));
  }
  for (const [k, rows] of Object.entries(plans)) {
    const id = ctx.c[k];
    const writer = CLIENTS.find((x) => x.key === k).care[0] === 'd' ? OWNER : NUTRI;
    const list = await api(writer, 'GET', `/clients/${id}/measurements?limit=50`);
    const done = new Set(list.items.map((x) => x.measuredAt.slice(0, 10)));
    for (const row of rows) {
      if (done.has(row.date)) continue;
      const consultationId = k === 'carlos' ? (ctx.consults?.[row.date] ?? null) : null;
      await api(writer, 'POST', `/clients/${id}/measurements`, {
        measuredAt: cr(row.date, k === 'carlos' ? '17:15' : '10:15'), values: row.values, bmrFormula: 'mifflin_st_jeor', consultationId,
        notes: k === 'carlos' && row.date === '2026-12-21' ? 'Medición de control antes de Navidad. Muy buen avance.' : null,
      });
    }
  }
  log('mediciones:', Object.entries(plans).map(([k, r]) => `${k} ${r.length}`).join(', '));
}

// -----------------------------------------------------------------------------
// Alimentos, planes alimenticios y plantillas
// -----------------------------------------------------------------------------
const foodCache = new Map();
async function food(name) {
  if (foodCache.has(name)) return foodCache.get(name);
  const res = await api(NUTRI, 'GET', `/foods?q=${encodeURIComponent(name)}&limit=50`);
  const f = res.items.find((x) => x.name === name) ?? res.items[0];
  if (!f) throw new Error(`No encontré el alimento ${name}`);
  foodCache.set(name, f.id);
  return f.id;
}
const g = (name, quantity, unit = 'g') => ({ food: name, quantity, unit });
async function items(list) {
  const out = [];
  for (const it of list) {
    if (typeof it === 'string') out.push({ description: it });
    else out.push({ foodId: await food(it.food), quantity: it.quantity, unit: it.unit });
  }
  return out;
}
async function ownFoods() {
  const own = await api(NUTRI, 'GET', '/foods?scope=own&limit=50');
  const want = [
    { name: 'Gallo pinto casero', groupCode: 'starch', kcal100g: 168, protein100g: 6.2, carbs100g: 28.5, fat100g: 3.4, fiber100g: 5.1, sodiumMg100g: 240, portions: [{ name: '1 taza', grams: 170, isDefault: true }, { name: '½ taza', grams: 85 }] },
    { name: 'Proteína de suero (whey), polvo', groupCode: 'protein_lean', kcal100g: 380, protein100g: 78, carbs100g: 8, fat100g: 5, allergenCodes: ['milk'], portions: [{ name: '1 medida', grams: 30, isDefault: true }] },
    { name: 'Picadillo de chayote', groupCode: 'vegetable', kcal100g: 45, protein100g: 1.2, carbs100g: 6.5, fat100g: 1.8, fiber100g: 2, portions: [{ name: '1 taza', grams: 160, isDefault: true }] },
  ];
  for (const f of want) if (!own.items.some((x) => x.name === f.name)) await api(NUTRI, 'POST', '/foods', f);
}

async function carlosPlanContent() {
  return {
    title: 'Plan de recomposición · fase 2',
    planType: 'mixed',
    validFrom: '2026-11-09',
    validTo: '2027-02-28',
    energyKcal: 2000, proteinG: 150, carbsG: 200, fatG: 67, waterGoalMl: 2500,
    notes: 'Comé cada 3 a 4 horas. Los fines de semana podés cambiar la cena por una comida libre con moderación. Café sin azúcar, máximo 2 al día.',
    meals: [
      { mealType: 'breakfast', name: 'Desayuno', scheduledTime: '07:00', daysOfWeek: DAYS.todos, exchanges: { starch: 2, protein_lean: 1, fruit: 1, fat: 1 }, instructions: 'El huevo puede ser revuelto o duro, sin manteca.',
        options: [
          { label: 'Gallo pinto con huevo', items: await items([g('Gallo pinto casero', 150), g('Huevo entero', 100), g('Tortilla de maíz', 30), g('Papaya', 150)]) },
          { label: 'Avena con banano', items: await items([g('Avena en hojuelas (cruda)', 40), g('Leche descremada', 250, 'ml'), g('Banano', 100), g('Almendras', 15)]) },
        ] },
      { mealType: 'morning_snack', name: 'Merienda de la mañana', scheduledTime: '10:00', daysOfWeek: DAYS.todos, exchanges: { dairy: 1, fruit: 1 },
        options: [
          { label: 'Yogur con fresas', items: await items([g('Yogur natural descremado', 200), g('Fresa', 100)]) },
          { label: 'Manzana y almendras', items: await items([g('Manzana', 150), g('Almendras', 15)]) },
        ] },
      { mealType: 'lunch', name: 'Almuerzo', scheduledTime: '12:30', daysOfWeek: DAYS.todos, exchanges: { starch: 2, vegetable: 2, protein_lean: 3, fat: 1 }, instructions: 'Llená la mitad del plato con vegetales.',
        options: [
          { label: 'Casado con pollo', items: await items([g('Arroz blanco cocido', 150), g('Frijoles negros cocidos', 100), g('Pechuga de pollo cocida sin piel', 120), g('Lechuga', 50), g('Tomate', 60), g('Aguacate', 30)]) },
          { label: 'Salmón con papa y brócoli', items: await items([g('Salmón cocido', 130), g('Papa cocida sin cáscara', 180), g('Brócoli cocido', 120), g('Aceite vegetal', 5, 'ml')]) },
        ] },
      { mealType: 'afternoon_snack', name: 'Merienda de la tarde', scheduledTime: '15:30', daysOfWeek: DAYS.todos, exchanges: { starch: 1, protein: 1 },
        options: [
          { label: 'Sándwich de queso', items: await items([g('Pan integral', 50), g('Queso fresco', 30), g('Tomate', 40)]) },
          { label: 'Piña con proteína', items: await items([g('Piña', 150), g('Proteína de suero (whey), polvo', 30)]) },
        ] },
      { mealType: 'dinner', name: 'Cena', scheduledTime: '19:00', daysOfWeek: DAYS.todos, exchanges: { starch: 1, vegetable: 2, protein_lean: 3 }, instructions: 'Cená antes de las 8:00 p. m. cuando puedas.',
        options: [
          { label: 'Tortillas con picadillo y carne', items: await items([g('Tortilla de maíz', 60), g('Carne molida de res magra, cocida', 100), g('Picadillo de chayote', 160)]) },
          { label: 'Ensalada de atún', items: await items([g('Atún en agua, escurrido', 120), g('Lechuga', 80), g('Pepino', 80), g('Galleta integral salada, industrial', 25)]) },
        ] },
    ],
    supplements: [
      { name: 'Omega 3', dose: '1 cápsula de 1000 mg', timingNote: 'Con el almuerzo', scheduledTime: '12:30', daysOfWeek: DAYS.todos },
      { name: 'Proteína de suero (whey)', dose: '1 medida en agua', timingNote: 'Después de entrenar', scheduledTime: '19:30', daysOfWeek: DAYS.lun | DAYS.mie | DAYS.vie },
    ],
  };
}

async function simplePlan(title, kcal, { validFrom, water = 2200, breakfast, lunch, dinner, snack }) {
  const meals = [
    { mealType: 'breakfast', name: 'Desayuno', scheduledTime: '07:00', daysOfWeek: DAYS.todos, exchanges: { starch: 2, protein_lean: 1, fruit: 1 }, options: [{ label: breakfast[0], items: await items(breakfast[1]) }] },
    { mealType: 'morning_snack', name: 'Merienda', scheduledTime: '10:00', daysOfWeek: DAYS.todos, exchanges: { fruit: 1 }, options: [{ label: snack[0], items: await items(snack[1]) }] },
    { mealType: 'lunch', name: 'Almuerzo', scheduledTime: '12:30', daysOfWeek: DAYS.todos, exchanges: { starch: 2, vegetable: 2, protein_lean: 3 }, options: [{ label: lunch[0], items: await items(lunch[1]) }] },
    { mealType: 'dinner', name: 'Cena', scheduledTime: '19:00', daysOfWeek: DAYS.todos, exchanges: { starch: 1, vegetable: 2, protein_lean: 2 }, options: [{ label: dinner[0], items: await items(dinner[1]) }] },
  ];
  return { title, planType: 'mixed', validFrom, energyKcal: kcal, waterGoalMl: water, meals, supplements: [] };
}

async function ensurePlan(who, clientId, content, publish) {
  const list = await api(who, 'GET', `/clients/${clientId}/meal-plans`);
  const same = list.find((p) => p.title === content.title && p.status !== 'archived');
  if (same) return same.id;
  const plan = await api(who, 'POST', `/clients/${clientId}/meal-plans`, { title: content.title });
  await api(who, 'PUT', `/clients/${clientId}/meal-plans/${plan.id}`, content);
  if (publish) await api(who, 'POST', `/clients/${clientId}/meal-plans/${plan.id}/publish`);
  return plan.id;
}

async function mealPlans() {
  await loadClients();
  await ownFoods();
  // Carlos: plan viejo archivado (fase 1) y el vigente (fase 2)
  const carlosPlans = await api(NUTRI, 'GET', `/clients/${ctx.c.carlos}/meal-plans`);
  if (!carlosPlans.length) {
    const old = await carlosPlanContent();
    const phase1 = { ...old, title: 'Plan inicial · fase 1', validFrom: '2026-08-31', validTo: null, energyKcal: 2100, proteinG: 120, notes: 'Primer plan: ordenar horarios y quitar bebidas azucaradas.' };
    const p1 = await api(NUTRI, 'POST', `/clients/${ctx.c.carlos}/meal-plans`, { title: phase1.title });
    await api(NUTRI, 'PUT', `/clients/${ctx.c.carlos}/meal-plans/${p1.id}`, phase1);
    await api(NUTRI, 'POST', `/clients/${ctx.c.carlos}/meal-plans/${p1.id}/publish`);
    await api(NUTRI, 'POST', `/clients/${ctx.c.carlos}/meal-plans/${p1.id}/archive`);
    // Que la fase 1 haya terminado cuando empezó la 2
    sql(`UPDATE meal_plans SET valid_to = '2026-11-08', published_at = '2026-08-31 23:30+00', archived_at = '2026-11-09 23:00+00' WHERE id = '${p1.id}'`);
  }
  ctx.plan = { carlos: await ensurePlan(NUTRI, ctx.c.carlos, await carlosPlanContent(), true) };
  sql(`UPDATE meal_plans SET published_at = '2026-11-09 23:40+00' WHERE id = '${ctx.plan.carlos}' AND published_at > '2026-11-10'`);

  const desayunoPinto = ['Gallo pinto con huevo', [g('Gallo pinto casero', 120), g('Huevo entero', 50), g('Papaya', 150)]];
  const casado = ['Casado con pollo', [g('Arroz blanco cocido', 120), g('Frijoles negros cocidos', 80), g('Pechuga de pollo cocida sin piel', 100), g('Lechuga', 60), g('Tomate', 60)]];
  ctx.plan.maria = await ensurePlan(NUTRI, ctx.c.maria, await simplePlan('Plan para bajar grasa', 1600, {
    validFrom: '2026-11-23', water: 2000, breakfast: ['Avena con fruta', [g('Avena en hojuelas (cruda)', 35), g('Leche descremada', 200, 'ml'), g('Fresa', 100)]], snack: ['Fruta', [g('Manzana', 150)]],
    lunch: casado, dinner: ['Tortilla con queso y ensalada', [g('Tortilla de maíz', 60), g('Queso fresco', 40), g('Pepino', 100)]],
  }), true);
  ctx.plan.jose = await ensurePlan(NUTRI, ctx.c.jose, await simplePlan('Plan de ganancia muscular', 2900, {
    validFrom: '2026-11-16', water: 3000, breakfast: ['Pinto con 2 huevos', [g('Gallo pinto casero', 200), g('Huevo entero', 100), g('Banano', 120)]], snack: ['Batido de proteína', [g('Proteína de suero (whey), polvo', 30), g('Banano', 100), g('Leche descremada', 250, 'ml')]],
    lunch: ['Casado doble', [g('Arroz blanco cocido', 200), g('Frijoles negros cocidos', 120), g('Pechuga de pollo cocida sin piel', 160), g('Aguacate', 50)]], dinner: ['Pasta con carne', [g('Pasta cocida', 200), g('Carne molida de res magra, cocida', 130), g('Tomate', 100)]],
  }), true);
  ctx.plan.valeria = await ensurePlan(NUTRI, ctx.c.valeria, await simplePlan('Plan para media maratón', 2300, {
    validFrom: '2026-11-30', water: 2800, breakfast: ['Avena con banano', [g('Avena en hojuelas (cruda)', 60), g('Leche descremada', 250, 'ml'), g('Banano', 120)]], snack: ['Yogur con mango', [g('Yogur natural descremado', 200), g('Mango', 120)]],
    lunch: ['Arroz con lentejas y vegetales', [g('Arroz integral hervido', 150), g('Lentejas cocidas', 150), g('Brócoli cocido', 100), g('Zanahoria cruda', 60)]], dinner: ['Tortilla con huevo y frijoles', [g('Tortilla de maíz', 60), g('Huevo entero', 100), g('Frijoles negros cocidos', 80)]],
  }), true);
  ctx.plan.andres = await ensurePlan(NUTRI, ctx.c.andres, await simplePlan('Plan para control de glicemia', 1800, {
    validFrom: day(1), water: 2000, breakfast: ['Huevo con tortilla', [g('Huevo entero', 100), g('Tortilla de maíz', 30), g('Tomate', 60)]], snack: ['Fruta entera', [g('Manzana', 120)]],
    lunch: casado, dinner: ['Pollo con vegetales', [g('Pechuga de pollo cocida sin piel', 100), g('Brócoli cocido', 150), g('Chayote cocido', 100)]],
  }), false); // borrador: arranque "en curso"
  ctx.plan.esteban = await ensurePlan(NUTRI, ctx.c.esteban, await simplePlan('Plan bajo en sodio', 1900, {
    validFrom: '2026-10-05', water: 2000, breakfast: desayunoPinto, snack: ['Fruta', [g('Naranja', 150)]], lunch: casado, dinner: ['Ensalada de atún', [g('Atún en agua, escurrido', 100), g('Lechuga', 80), g('Tomate', 80)]],
  }), true);
  ctx.plan.kevin = await ensurePlan(NUTRI, ctx.c.kevin, await simplePlan('Plan para rendimiento en fútbol', 2700, {
    validFrom: '2026-12-07', water: 3000, breakfast: ['Pinto con huevo y fruta', [g('Gallo pinto casero', 180), g('Huevo entero', 100), g('Banano', 120)]], snack: ['Yogur con avena', [g('Yogur natural descremado', 200), g('Avena en hojuelas (cruda)', 30)]],
    lunch: ['Casado con pollo', [g('Arroz blanco cocido', 200), g('Frijoles negros cocidos', 120), g('Pechuga de pollo cocida sin piel', 140), g('Plátano maduro cocido', 80)]], dinner: ['Pasta con atún', [g('Pasta cocida', 180), g('Atún en agua, escurrido', 100), g('Tomate', 80)]],
  }), true);
  log('planes: Carlos (fase 1 archivada y fase 2 vigente), María, José, Valeria, Kevin y Esteban vigentes; Andrés en borrador');
}

async function mealTemplates() {
  const list = await api(NUTRI, 'GET', '/meal-plan-templates');
  const want = [
    ['Plantilla · 1 600 kcal para bajar grasa', 1600],
    ['Plantilla · 2 000 kcal recomposición', 2000],
    ['Plantilla · 2 800 kcal ganancia muscular', 2800],
  ];
  for (const [title, kcal] of want) {
    if (list.some((t) => t.title === title)) continue;
    const t = await api(NUTRI, 'POST', '/meal-plan-templates', { title });
    const content = await simplePlan(title, kcal, {
      validFrom: null, breakfast: ['Gallo pinto con huevo', [g('Gallo pinto casero', kcal > 2500 ? 200 : 120), g('Huevo entero', kcal > 2500 ? 100 : 50), g('Papaya', 150)]],
      snack: ['Fruta y yogur', [g('Yogur natural descremado', 150), g('Fresa', 100)]],
      lunch: ['Casado con pollo', [g('Arroz blanco cocido', kcal > 2500 ? 200 : 120), g('Frijoles negros cocidos', 80), g('Pechuga de pollo cocida sin piel', kcal > 2500 ? 160 : 100), g('Lechuga', 60)]],
      dinner: ['Tortilla con carne y picadillo', [g('Tortilla de maíz', 60), g('Carne molida de res magra, cocida', 90), g('Picadillo de chayote', 160)]],
    });
    delete content.validFrom;
    await api(NUTRI, 'PUT', `/meal-plan-templates/${t.id}`, { ...content, notes: 'Plantilla de la clínica. Ajustá las cantidades a cada persona.' });
  }
  log('plantillas de planes:', want.length);
}

// -----------------------------------------------------------------------------
// Ejercicios, rutinas y plantillas
// -----------------------------------------------------------------------------
const exCache = new Map();
async function exercise(name) {
  if (exCache.has(name)) return exCache.get(name);
  const res = await api(TRAINER, 'GET', `/exercises?q=${encodeURIComponent(name)}&limit=50`);
  const e = res.items.find((x) => x.name === name) ?? res.items[0];
  if (!e) throw new Error(`No encontré el ejercicio ${name}`);
  exCache.set(name, e.id);
  return e.id;
}
async function ownExercises() {
  const own = await api(TRAINER, 'GET', '/exercises?scope=own&limit=50');
  const groups = await api(TRAINER, 'GET', '/muscle-groups');
  const mg = (code) => groups.find((x) => x.code === code)?.id ?? null;
  const want = [
    { name: 'Sentadilla goblet con pausa', primaryMuscleGroupId: mg('quadriceps'), secondaryMuscleGroupIds: [mg('glutes'), mg('core')].filter(Boolean), equipment: 'Mancuerna o pesa rusa', difficulty: 'intermediate', instructions: 'Sostené la mancuerna pegada al pecho. Bajá controlado 3 segundos, pausá 2 segundos abajo con la espalda recta y subí empujando el piso con todo el pie.', image: 'ejercicio-sentadilla-goblet.jpg', video: 'https://www.youtube.com/watch?v=MeIiIdhvXT4' },
    { name: 'Circuito de agilidad con conos', primaryMuscleGroupId: mg('full_body'), secondaryMuscleGroupIds: [mg('cardio')].filter(Boolean), equipment: 'Conos', difficulty: 'intermediate', instructions: 'Cinco conos en zigzag a 3 m. Recorré el circuito lo más rápido posible, 6 vueltas con 45 s de descanso.' },
  ];
  for (const w of want) {
    let e = own.items.find((x) => x.name === w.name);
    if (!e) {
      const { image, video, ...body } = w;
      e = await api(TRAINER, 'POST', '/exercises', body);
      if (image) await api(TRAINER, 'POST', `/exercises/${e.id}/images?caption=${encodeURIComponent('Posición abajo, con la pausa')}`, undefined, { raw: readFileSync(join(IMG, image)), contentType: 'image/jpeg' });
      if (video) await api(TRAINER, 'POST', `/exercises/${e.id}/videos`, { url: video, caption: 'Técnica de la sentadilla goblet' }, { allow: [400] });
    }
    exCache.set(w.name, e.id);
  }
}
const ex = (name, sets, reps, load, restSeconds = 90, notes = null) => ({ name, sets, reps, load, restSeconds, notes });
async function sessionsOf(list) {
  const out = [];
  for (const s of list) {
    const exercises = [];
    for (const e of s.exercises) exercises.push({ exerciseId: await exercise(e.name), sets: e.sets, reps: e.reps, load: e.load, restSeconds: e.restSeconds, notes: e.notes });
    out.push({ name: s.name, daysOfWeek: s.daysOfWeek, scheduledTime: s.scheduledTime, focus: s.focus, notes: s.notes ?? null, exercises });
  }
  return out;
}
const CARLOS_SESSIONS = [
  { name: 'Torso', daysOfWeek: DAYS.lun, scheduledTime: '18:00', focus: 'Pecho, espalda y brazos', exercises: [
    ex('Press de banca con barra', 4, '8', '50 kg', 120), ex('Remo con barra', 4, '10', '40 kg', 90), ex('Press de hombro con mancuernas', 3, '10', '12 kg', 90, 'Si molesta el hombro, bajá el peso.'),
    ex('Jalón al pecho', 3, '12', '45 kg'), ex('Curl de bíceps con mancuernas', 3, '12', '10 kg', 60), ex('Extensión de tríceps en polea', 3, '12', '20 kg', 60)] },
  { name: 'Pierna y zona media', daysOfWeek: DAYS.mie, scheduledTime: '18:00', focus: 'Cuádriceps, glúteos y core', exercises: [
    ex('Sentadilla goblet con pausa', 4, '10', '20 kg', 120), ex('Peso muerto rumano', 4, '8', '50 kg', 120), ex('Zancadas', 3, '12 por pierna', '8 kg', 90),
    ex('Prensa de piernas', 3, '12', '100 kg'), ex('Elevación de talones', 4, '15', 'Peso corporal', 45), ex('Plancha', 3, '45 s', null, 45)] },
  { name: 'Cuerpo completo y cardio', daysOfWeek: DAYS.vie, scheduledTime: '18:00', focus: 'Acondicionamiento', exercises: [
    ex('Balanceo con pesa rusa', 4, '15', '16 kg', 60), ex('Lagartija (flexión de brazos)', 3, '12', null, 60), ex('Remo con mancuerna a una mano', 3, '10 por lado', '18 kg', 60),
    ex('Empuje de cadera (hip thrust)', 3, '12', '40 kg', 90), ex('Escaladores', 3, '40 s', null, 30), ex('Trote en banda', 1, '20 min', 'Ritmo moderado', 0)] },
];
async function ensureRoutine(who, clientId, content, publish) {
  const list = await api(who, 'GET', `/clients/${clientId}/routines`);
  const same = list.find((p) => p.name === content.name && p.status !== 'archived');
  if (same) return same.id;
  const r = await api(who, 'POST', `/clients/${clientId}/routines`, { name: content.name });
  await api(who, 'PUT', `/clients/${clientId}/routines/${r.id}`, content);
  if (publish) await api(who, 'POST', `/clients/${clientId}/routines/${r.id}/publish`);
  return r.id;
}
async function routines() {
  await loadClients();
  await ownExercises();
  ctx.routine = {};
  ctx.routine.carlos = await ensureRoutine(TRAINER, ctx.c.carlos, {
    name: 'Fuerza y recomposición · fase 2', goal: 'Ganar fuerza conservando masa muscular mientras baja la grasa', validFrom: '2026-11-09', validTo: '2027-02-28',
    notes: 'Calentá 10 minutos antes de cada sesión. Subí el peso cuando completes todas las repeticiones con buena técnica.', sessions: await sessionsOf(CARLOS_SESSIONS),
  }, true);
  sql(`UPDATE training_routines SET published_at = '2026-11-09 23:50+00' WHERE id = '${ctx.routine.carlos}' AND published_at > '2026-11-10'`);
  const fullBody = (time) => [
    { name: 'Cuerpo completo A', daysOfWeek: DAYS.lun | DAYS.jue, scheduledTime: time, focus: 'Fuerza general', exercises: [ex('Sentadilla con barra', 4, '8', '60 kg', 120), ex('Press de banca con barra', 4, '8', '55 kg', 120), ex('Remo sentado en polea', 3, '10', '50 kg'), ex('Plancha', 3, '45 s', null, 45)] },
    { name: 'Cuerpo completo B', daysOfWeek: DAYS.mar | DAYS.vie, scheduledTime: time, focus: 'Hipertrofia', exercises: [ex('Peso muerto', 4, '6', '80 kg', 150), ex('Press inclinado con mancuernas', 3, '10', '20 kg'), ex('Dominadas', 3, '8', 'Asistidas', 90), ex('Curl martillo', 3, '12', '12 kg', 60)] },
  ];
  ctx.routine.jose = await ensureRoutine(TRAINER, ctx.c.jose, { name: 'Hipertrofia 4 días', goal: 'Ganar masa muscular', validFrom: '2026-11-16', sessions: await sessionsOf(fullBody('06:30')) }, true);
  ctx.routine.valeria = await ensureRoutine(TRAINER, ctx.c.valeria, {
    name: 'Fuerza para corredoras', goal: 'Prevenir lesiones y mejorar la economía de carrera', validFrom: '2026-11-30',
    sessions: await sessionsOf([
      { name: 'Fuerza de pierna', daysOfWeek: DAYS.mar | DAYS.jue, scheduledTime: '17:30', focus: 'Pierna unilateral', exercises: [ex('Sentadilla búlgara', 3, '10 por pierna', '8 kg'), ex('Peso muerto rumano', 3, '10', '30 kg'), ex('Subida al cajón', 3, '12 por pierna', null, 60), ex('Elevación de talones', 3, '20', null, 45)] },
      { name: 'Core y movilidad', daysOfWeek: DAYS.sab, scheduledTime: '08:00', focus: 'Estabilidad', exercises: [ex('Dead bug', 3, '12', null, 45), ex('Bird dog', 3, '12', null, 45), ex('Plancha lateral', 3, '30 s por lado', null, 30)] },
    ]),
  }, true);
  ctx.routine.kevin = await ensureRoutine(TRAINER, ctx.c.kevin, {
    name: 'Pretemporada de fútbol', goal: 'Velocidad, potencia y resistencia', validFrom: '2026-12-07',
    sessions: await sessionsOf([
      { name: 'Potencia', daysOfWeek: DAYS.lun | DAYS.jue, scheduledTime: '17:00', focus: 'Saltos y fuerza explosiva', exercises: [ex('Sentadilla con barra', 4, '5', '70 kg', 150), ex('Burpee', 4, '10', null, 60), ex('Zancadas', 3, '10 por pierna', '10 kg'), ex('Saltar la cuerda', 4, '1 min', null, 45)] },
      { name: 'Agilidad y resistencia', daysOfWeek: DAYS.mar | DAYS.sab, scheduledTime: '07:00', focus: 'Cambios de dirección', exercises: [ex('Circuito de agilidad con conos', 6, '1 vuelta', null, 45), ex('Escaladores', 4, '40 s', null, 30), ex('Trote en banda', 1, '25 min', 'Intervalos 1:1', 0)] },
    ]),
  }, true);
  ctx.routine.paola = await ensureRoutine(TRAINER, ctx.c.paola, { name: 'Tonificación 3 días', goal: 'Ganar fuerza y masa muscular', validFrom: day(1), sessions: await sessionsOf(fullBody('18:30')) }, false);
  log('rutinas: Carlos, José, Valeria, Kevin vigentes; Paola en borrador');
}
async function routineTemplates() {
  const list = await api(TRAINER, 'GET', '/routine-templates');
  const want = [
    ['Plantilla · Principiante 3 días cuerpo completo', [{ name: 'Cuerpo completo', daysOfWeek: DAYS.lun | DAYS.mie | DAYS.vie, scheduledTime: null, focus: 'Técnica y adaptación', exercises: [ex('Sentadilla con peso corporal', 3, '12', null, 60), ex('Lagartija (flexión de brazos)', 3, '10', null, 60), ex('Remo con mancuerna a una mano', 3, '12', '8 kg', 60), ex('Puente de glúteos', 3, '15', null, 45), ex('Plancha', 3, '30 s', null, 30)] }]],
    ['Plantilla · Torso y pierna 4 días', [
      { name: 'Torso', daysOfWeek: DAYS.lun | DAYS.jue, scheduledTime: null, focus: 'Empuje y tracción', exercises: [ex('Press de banca con barra', 4, '8'), ex('Remo con barra', 4, '10'), ex('Elevaciones laterales', 3, '15', null, 45), ex('Face pull en polea', 3, '15', null, 45)] },
      { name: 'Pierna', daysOfWeek: DAYS.mar | DAYS.vie, scheduledTime: null, focus: 'Fuerza de pierna', exercises: [ex('Sentadilla con barra', 4, '8'), ex('Curl femoral', 3, '12'), ex('Extensión de cuádriceps', 3, '12'), ex('Abducción de cadera', 3, '15', null, 45)] },
    ]],
    ['Plantilla · Acondicionamiento en casa', [{ name: 'Circuito en casa', daysOfWeek: DAYS.mar | DAYS.jue | DAYS.sab, scheduledTime: null, focus: 'Sin equipo', exercises: [ex('Saltos de tijera', 3, '40 s', null, 20), ex('Sentadilla con peso corporal', 3, '15', null, 30), ex('Escaladores', 3, '30 s', null, 20), ex('Abdominal corto (crunch)', 3, '20', null, 30)] }]],
  ];
  for (const [name, sessions] of want) {
    if (list.some((t) => t.name === name)) continue;
    const t = await api(TRAINER, 'POST', '/routine-templates', { name });
    await api(TRAINER, 'PUT', `/routine-templates/${t.id}`, { name, goal: 'Plantilla de la clínica', notes: 'Ajustá cargas y repeticiones a cada persona.', sessions: await sessionsOf(sessions) });
  }
  log('plantillas de rutinas:', want.length);
}

export {
  org, consentDocs, customFields, team, services, availability, clients, records, consultations, measurements, mealPlans, mealTemplates, routines, routineTemplates,
  ctx, CLIENTS, loadTeam, loadClients, loadServices, problems, OWNER, NUTRI, TRAINER, ASSISTANT, CLIENT, IMG,
};
