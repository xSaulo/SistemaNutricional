import {
  addDaysIso,
  type AgendaOptions,
  type Appointment,
  availableSlots,
  type Availability,
  bookingDuration,
  buildOnboarding,
  type ClientOnboardingRow,
  type Consultation,
  type ConsultationLink,
  type ConsultationRecord,
  type Page,
  type Routine,
  type RoutineAssignInput,
  type RoutineSummary,
  type TrainingClientRow,
  type WorkoutLog,
  scheduleWindows,
} from '@sn/shared';

/**
 * Demo sin servidor: responde a /api/... con lo que la API real respondió al
 * grabar cada pantalla con cada rol (demo/record.mjs). Lo que se escribe
 * responde como si se hubiera guardado, pero nada se guarda.
 */
export type DemoRole = 'owner' | 'nutritionist' | 'trainer' | 'client';

type Entry = { s: number; j?: unknown; t?: string; b64?: string };
type Store = Record<string, Entry>;

let data: Record<DemoRole, Store> = { owner: {}, nutritionist: {}, trainer: {}, client: {} };
const ROLE_KEY = 'sn-demo-role';
let role: DemoRole | null = null;
const overlay = new Map<string, unknown>();
/** Clientes creados en esta visita (D154): sus listas empiezan vacías. */
const freshClients = new Set<string>();
/** Consultas iniciadas desde una cita en esta visita (D157). */
const links = new Map<string, ConsultationLink>();
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export function demoRole(): DemoRole | null {
  return role;
}

export function setDemoRole(next: DemoRole | null) {
  role = next;
  overlay.clear();
  freshClients.clear();
  links.clear();
  try {
    if (next) sessionStorage.setItem(ROLE_KEY, next);
    else sessionStorage.removeItem(ROLE_KEY);
  } catch {
    /* sin almacenamiento */
  }
}

const roleOrder = (): DemoRole[] => {
  const all: DemoRole[] = ['owner', 'nutritionist', 'trainer', 'client'];
  return role ? [role, ...all.filter((r) => r !== role)] : all;
};

/** Busca lo grabado: el mismo rol primero, luego los demás; luego sin filtros y luego con otros ids. */
function lookup(key: string, exact = false): Entry | undefined {
  const order = roleOrder();
  const own = role ? data[role] : {};
  if (own[key]) return own[key];
  // Lo de la sesión nunca se toma de otro rol.
  if (key.startsWith('GET /auth/')) return undefined;
  for (const r of order) if (data[r][key]) return data[r][key];
  if (exact) return undefined;
  const [pathOnly = '', query = ''] = key.split('?');
  const params = new URLSearchParams(query);
  const near = (store: Store) => {
    let best: Entry | undefined;
    let bestScore = -1;
    for (const k of Object.keys(store)) {
      const [p, q = ''] = k.split('?');
      if (p !== pathOnly) continue;
      const other = new URLSearchParams(q);
      let score = 0;
      for (const [name, value] of params) if (other.get(name) === value) score += 2;
      else if (other.has(name)) score += 1;
      if (score > bestScore) {
        bestScore = score;
        best = store[k];
      }
    }
    return best;
  };
  for (const r of order) {
    const hit = near(data[r]);
    if (hit) return hit;
  }
  // Otro id del mismo tipo (por ejemplo, un cliente recién creado en la demo).
  const pattern = pathOnly.replace(UUID, ':id');
  if (pattern === pathOnly) return undefined;
  for (const r of order) {
    for (const k of Object.keys(data[r])) {
      const e = data[r][k];
      if ((k.split('?')[0] ?? '').replace(UUID, ':id') === pattern && e && e.s < 400) return e;
    }
  }
  return undefined;
}

const json = (body: unknown, status = 200) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const notFound = () => json({ error: { code: 'not_found', message: 'Esta parte no está en la demostración.' } }, 404);

function fromB64(entry: Entry): Blob {
  const raw = atob(entry.b64 ?? '');
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Blob([bytes], { type: entry.t || 'application/octet-stream' });
}

function respond(entry: Entry): Response {
  if (entry.b64 !== undefined) return new Response(fromB64(entry), { status: entry.s, headers: { 'Content-Type': entry.t ?? '' } });
  if (entry.s === 204) return new Response(null, { status: 204 });
  return json(entry.j, entry.s);
}

const newId = () => crypto.randomUUID?.() ?? `${Date.now().toString(16)}-0000-4000-8000-000000000000`;

/**
 * Espacios libres del equipo (D154) que no se grabaron: salen del horario
 * grabado de esa persona (o de cualquiera), sin citas ocupadas.
 */
function demoTeamSlots(path: string): Response {
  const q = new URLSearchParams(path.split('?')[1] ?? '');
  const membershipId = q.get('membershipId') ?? '';
  const options = lookup('GET /appointments/options')?.j as AgendaOptions | undefined;
  const avail = lookup(`GET /appointments/availability/${membershipId}`)?.j as Availability | undefined;
  const tz = options?.timezone ?? 'America/Costa_Rica';
  const pro = options?.professionals.find((p) => p.membershipId === membershipId);
  const service = options?.services.find((s) => s.id === q.get('serviceId'));
  const durationMin = bookingDuration(avail?.appointmentMinutes ?? pro?.appointmentMinutes, service?.durationMin);
  const windows = avail?.windows.length
    ? avail.windows
    : [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, startTime: '08:00', endTime: '17:00', slotMinutes: 60 }));
  const from = q.get('from') ?? '';
  const slots = availableSlots({
    windows: scheduleWindows({ windows, appointmentMinutes: durationMin, lunch: avail?.lunch ?? { startTime: '12:00', endTime: '13:00' } }),
    busy: [],
    from,
    to: q.get('to') ?? addDaysIso(from, 30),
    durationMin,
    timeZone: tz,
    now: new Date(),
    minNoticeHours: 0,
    maxDaysAhead: 30,
  });
  return json({ timezone: tz, durationMin, slots: slots.map((s) => ({ startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString() })) });
}

/** Cerrar y agendar (D154): arma el cliente, la cita y la solicitud convertida, y deja la ficha nueva a mano. */
function demoConvertLead(path: string, body: Record<string, unknown>): Response {
  const leadId = path.split('/')[2] ?? '';
  const lists = ['new', 'contacted', 'discarded', 'all'].flatMap((st) => ((lookup(`GET /leads?status=${st}`)?.j as { items?: Record<string, unknown>[] })?.items ?? []));
  const lead = lists.find((l) => l.id === leadId) ?? {};
  const store = data[role ?? 'owner'];
  const sampleKey = Object.keys(store).find((k) => /^GET \/clients\/[0-9a-f-]{36}$/i.test(k) && store[k]?.s === 200);
  const sample = sampleKey ? (store[sampleKey]?.j as Record<string, unknown>) : undefined;
  const clientId = newId();
  const now = new Date().toISOString();
  const client = {
    ...(sample ?? {}),
    id: clientId,
    code: '00042',
    firstName: body.firstName,
    lastName: body.lastName,
    email: body.email ?? lead.email ?? null,
    phone: body.phone ?? lead.phone ?? null,
    status: 'prospect',
    hasPortalAccess: false,
    birthDate: null,
    city: null,
    occupation: null,
    tags: [],
    createdAt: now,
    updatedAt: now,
  };
  overlay.set(`/clients/${clientId}`, client);
  freshClients.add(clientId);
  const appt = body.appointment as Record<string, unknown> | null | undefined;
  const options = lookup('GET /appointments/options')?.j as AgendaOptions | undefined;
  let appointment: unknown = null;
  if (appt) {
    const pro = options?.professionals.find((p) => p.membershipId === appt.membershipId);
    const service = options?.services.find((s) => s.id === appt.serviceId);
    const minutes = bookingDuration(pro?.appointmentMinutes, service?.durationMin);
    appointment = {
      id: newId(),
      clientId,
      clientName: `${body.firstName} ${body.lastName}`,
      membershipId: appt.membershipId,
      professionalName: pro?.name ?? 'Tu equipo',
      serviceId: appt.serviceId ?? null,
      serviceName: service?.name ?? null,
      startsAt: appt.startsAt,
      endsAt: new Date(Date.parse(String(appt.startsAt)) + minutes * 60_000).toISOString(),
      status: 'confirmed',
      mode: appt.mode ?? 'in_person',
      location: appt.location ?? null,
      meetingUrl: appt.meetingUrl ?? null,
      notes: appt.notes ?? null,
      cancelledReason: null,
      requestedByClient: false,
      createdAt: now,
    };
  }
  const a = appointment as { startsAt: string } | null;
  overlay.set(
    `/clients/${clientId}/onboarding`,
    buildOnboarding({
      consents: { granted: 0, required: 2 },
      intake: { hasGoals: false, hasActivity: false, started: false },
      consultations: { count: 0, lastAt: null },
      measurements: { count: 0, lastAt: null },
      mealPlan: 'none',
      routine: 'none',
      portal: { access: false, hasEmail: !!client.email },
      questionnaire: { active: false },
      appointment: a ? { startsAt: a.startsAt, status: 'confirmed' } : null,
    }),
  );
  if (appointment) overlay.set(`/clients/${clientId}/appointments`, { upcoming: [appointment], items: [], nextCursor: null });
  return json({ lead: { ...lead, status: 'converted', convertedClientId: clientId }, client, appointment });
}

/** Lista de consultas del cliente: lo de esta visita encima de lo grabado. */
function consultationsOf(clientId: string): Page<Consultation> {
  const key = `/clients/${clientId}/consultations`;
  const kept = overlay.get(key) as Page<Consultation> | undefined;
  if (kept) return kept;
  const recorded = freshClients.has(clientId) ? undefined : (lookup(`GET ${key}?limit=20`)?.j as Page<Consultation> | undefined);
  return { items: recorded?.items ?? [], nextCursor: null };
}

/**
 * Consulta desde la cita, «Finalizar consulta» y su registro (D157). La
 * bitácora de las grabadas se arma con lo que se sabe de cada una.
 */
function demoConsultations(pathOnly: string, method: string, body: unknown): Response | null {
  if (method === 'GET' && pathOnly === '/consultations/by-appointment') return null; // la arma handle con la consulta
  const m = /^\/clients\/([0-9a-f-]{36})\/consultations(?:\/([0-9a-f-]{36})(\/close|\/record)?)?$/i.exec(pathOnly);
  if (!m) return null;
  const [, clientId = '', id, tail] = m;
  const list = consultationsOf(clientId);
  if (method === 'GET' && id && tail === '/record') {
    const c = list.items.find((x) => x.id === id);
    if (!c) return notFound();
    const log: ConsultationRecord['log'] = [];
    if (c.appointmentId) log.push({ at: c.createdAt, kind: 'appointment', label: 'Marcó la cita como atendida', actorName: c.professionalName, times: 1 });
    log.push({ at: c.createdAt, kind: 'consultation', label: 'Inició la consulta', actorName: c.professionalName, times: 1 });
    if (c.notes || c.assessment || c.planNotes) log.push({ at: c.createdAt, kind: 'consultation', label: 'Anotó en la consulta', actorName: c.professionalName, times: 1 });
    if (c.closedAt) log.push({ at: c.closedAt, kind: 'consultation', label: 'Finalizó la consulta', actorName: c.professionalName, times: 1 });
    const record: ConsultationRecord = {
      consultationId: c.id,
      from: c.createdAt,
      to: c.closedAt ?? new Date().toISOString(),
      open: !c.closedAt,
      summary: { measurements: 0, mealPlanPublished: false, routinePublished: false, recordChanges: 0, appointmentsBooked: 0 },
      log,
    };
    return json(record);
  }
  if (method === 'POST' && !id) {
    const sent = (body ?? {}) as Partial<Consultation> & { appointmentId?: string | null };
    const me = lookup('GET /auth/me')?.j as { user?: { firstName?: string; lastName?: string } } | undefined;
    const now = new Date().toISOString();
    const c: Consultation = {
      id: newId(),
      consultationType: sent.consultationType ?? 'follow_up',
      occurredAt: sent.occurredAt ?? now,
      durationMin: sent.durationMin ?? null,
      reason: sent.reason ?? null,
      notes: sent.notes ?? null,
      assessment: sent.assessment ?? null,
      planNotes: sent.planNotes ?? null,
      nextVisitOn: sent.nextVisitOn ?? null,
      customFields: {},
      membershipId: '',
      professionalName: `${me?.user?.firstName ?? ''} ${me?.user?.lastName ?? ''}`.trim() || 'Tu equipo',
      appointmentId: sent.appointmentId ?? null,
      closedAt: null,
      createdAt: now,
    };
    overlay.set(`/clients/${clientId}/consultations`, { items: [c, ...list.items], nextCursor: null });
    if (c.appointmentId) links.set(c.appointmentId, { appointmentId: c.appointmentId, consultationId: c.id, clientId, closedAt: null });
    return json(c, 201);
  }
  if (id && (method === 'PATCH' || (method === 'POST' && tail === '/close'))) {
    const now = new Date().toISOString();
    const items = list.items.map((x) => (x.id !== id ? x : method === 'PATCH' ? { ...x, ...(body as object) } : { ...x, closedAt: x.closedAt ?? now }));
    overlay.set(`/clients/${clientId}/consultations`, { items, nextCursor: null });
    const c = items.find((x) => x.id === id);
    if (c?.appointmentId && c.closedAt) links.set(c.appointmentId, { appointmentId: c.appointmentId, consultationId: c.id, clientId, closedAt: c.closedAt });
    return c ? json(c) : notFound();
  }
  return null;
}

/** Citas ligadas a consultas: las de esta visita y las grabadas que dicen de qué cita salieron. */
function demoLinks(path: string): Response {
  const ids = (new URLSearchParams(path.split('?')[1] ?? '').get('appointmentIds') ?? '').split(',').filter(Boolean);
  return json(ids.map((id) => links.get(id)).filter(Boolean));
}

/** La cita queda atendida al iniciar su consulta (D157), también en lo grabado. */
function attended(j: unknown): unknown {
  if (!links.size || !j || typeof j !== 'object') return j;
  const fix = (a: Appointment) => (links.has(a.id) && (a.status === 'confirmed' || a.status === 'requested') ? { ...a, status: 'completed' } : a);
  const o = j as { appointments?: Appointment[]; upcoming?: Appointment[]; past?: Appointment[] };
  return {
    ...o,
    ...(o.appointments ? { appointments: o.appointments.map(fix) } : {}),
    ...(o.upcoming ? { upcoming: o.upcoming.filter((a) => !links.has(a.id)) } : {}),
    ...(o.past || o.upcoming ? { past: [...(o.upcoming ?? []).filter((a) => links.has(a.id)).map(fix), ...(o.past ?? [])] } : {}),
  };
}

const routinesOf = (clientId: string): RoutineSummary[] => {
  const path = `/clients/${clientId}/routines`;
  if (overlay.has(path)) return overlay.get(path) as RoutineSummary[];
  return freshClients.has(clientId) ? [] : ((lookup(`GET ${path}`, true)?.j as RoutineSummary[] | undefined) ?? []);
};

/** «Entrenamientos» (D158): se arma con la lista de clientes y las rutinas y registros grabados de cada uno. */
function demoTrainingClients(path: string): Response {
  const q = new URLSearchParams(path.split('?')[1] ?? '');
  const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const recorded = lookup('GET /onboarding/clients?status=current&limit=100')?.j as Page<ClientOnboardingRow> | undefined;
  const items: TrainingClientRow[] = (recorded?.items ?? [])
    .filter(({ client }) => client.status !== 'discharged')
    .map(({ client }) => {
      const routines = routinesOf(client.id);
      const active = routines.find((r) => r.status === 'active');
      const draft = routines.find((r) => r.status === 'draft');
      const log = (lookup(`GET /clients/${client.id}/workouts?limit=10`, true)?.j as Page<WorkoutLog> | undefined)?.items.find((l) => l.status !== 'skipped');
      return {
        client,
        active: active ? { id: active.id, name: active.name, validFrom: active.validFrom, validTo: active.validTo } : null,
        draft: draft ? { id: draft.id, name: draft.name } : null,
        lastWorkout: log ? { performedOn: log.performedOn, sessionName: log.sessionName, status: log.status } : null,
      };
    });
  const text = plain(q.get('q') ?? '');
  const routine = q.get('routine') ?? 'all';
  return json({
    items: items.filter(
      (r) => (routine === 'all' || (routine === 'with') === !!r.active) && plain(`${r.client.firstName} ${r.client.lastName} ${r.client.code} ${r.client.email ?? ''}`).includes(text),
    ),
    nextCursor: null,
  });
}

/** Asignar en la demo: la plantilla queda vigente en cada cliente durante esta visita. */
function demoAssign(input: RoutineAssignInput): Response {
  const template = lookup(`GET /routine-templates/${input.templateId}`, true)?.j as Routine | undefined;
  if (!template) return notFound();
  const now = new Date().toISOString();
  for (const clientId of input.clientIds) {
    const before = routinesOf(clientId);
    const next: Routine = {
      ...template,
      id: newId(),
      clientId,
      isTemplate: false,
      status: 'active',
      version: Math.max(0, ...before.map((r) => r.version)) + 1,
      validFrom: now.slice(0, 10),
      basedOnRoutineId: template.id,
      publishedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    overlay.set(`/clients/${clientId}/routines/${next.id}`, next);
    overlay.set(`/clients/${clientId}/routines`, [next, ...before.map((r) => (r.status === 'active' ? { ...r, status: 'archived' as const, archivedAt: now } : r))]);
  }
  return json({ assigned: input.clientIds.length }, 201);
}

async function handle(path: string, method: string, body: unknown): Promise<Response> {
  const key = `${method} ${path}`;
  const pathOnly = path.split('?')[0] ?? path;
  if (method === 'GET' && pathOnly === '/training/clients') return demoTrainingClients(path);
  if (method === 'POST' && pathOnly === '/training/assignments') return demoAssign((body ?? {}) as RoutineAssignInput);
  const consult = demoConsultations(pathOnly, method, body);
  if (consult) return consult;
  if (method === 'GET' && pathOnly === '/consultations/by-appointment') return demoLinks(path);
  if (method === 'GET' && links.size && (pathOnly === '/appointments' || /^\/clients\/[0-9a-f-]{36}\/appointments$/i.test(pathOnly))) {
    const hit = overlay.has(pathOnly) ? { s: 200, j: overlay.get(pathOnly) } : lookup(key);
    if (hit && hit.s < 400) return json(attended(hit.j));
  }
  if (method === 'GET') {
    if (overlay.has(pathOnly)) return json(overlay.get(pathOnly));
    if (pathOnly === '/auth/me' && !role) return json({ error: { code: 'unauthorized', message: 'Elegí una vista.' } }, 401);
    // Listas por ids (por ejemplo, los alimentos de un plan): se arman con el detalle de cada uno.
    const ids = new URLSearchParams(path.split('?')[1] ?? '').get('ids');
    if (ids && !lookup(key, true)) {
      const items = ids
        .split(',')
        .map((id) => lookup(`GET ${pathOnly}/${id}`, true)?.j)
        .filter(Boolean);
      return json({ items, nextCursor: null });
    }
    if (pathOnly === '/appointments/slots' && !lookup(key, true)) return demoTeamSlots(path);
    const fresh = /^\/clients\/([0-9a-f-]{36})\//i.exec(pathOnly)?.[1];
    if (fresh && freshClients.has(fresh)) {
      // Un cliente recién creado no tiene nada todavía: la forma de otro cliente, vacía.
      const like = lookup(key)?.j;
      if (Array.isArray(like)) return json([]);
      if (like && typeof like === 'object' && 'items' in like) return json({ ...(like as object), items: [], nextCursor: null });
    }
    if (!lookup(key, true)) console.warn('[demo] sin grabar', key);
    const hit = lookup(key);
    return hit ? respond(hit) : notFound();
  }
  if (pathOnly === '/auth/refresh') return role ? json({ ok: true }) : json({ error: { code: 'unauthorized', message: '' } }, 401);
  if (pathOnly === '/auth/logout') {
    setDemoRole(null);
    window.dispatchEvent(new Event('sn-demo-logout'));
    return new Response(null, { status: 204 });
  }
  if (pathOnly === '/auth/login') {
    const email = String((body as { email?: string })?.email ?? '').toLowerCase();
    const next: DemoRole = email.startsWith('cliente') ? 'client' : email.startsWith('nutri') ? 'nutritionist' : email.startsWith('entrena') ? 'trainer' : 'owner';
    setDemoRole(next);
    const me = data[next]['GET /auth/me'];
    return me ? respond(me) : notFound();
  }
  if (pathOnly === '/auth/switch-profile') {
    const me = role && data[role]['GET /auth/me'];
    return me ? respond(me) : notFound();
  }
  if (method === 'DELETE') return new Response(null, { status: 204 });
  if (method === 'POST' && /^\/leads\/[^/]+\/convert$/.test(pathOnly)) return demoConvertLead(pathOnly, (body ?? {}) as Record<string, unknown>);
  // Escrituras: se responde con lo grabado de esa misma ruta, con lo enviado encima.
  const current = overlay.get(pathOnly) ?? lookup(`GET ${pathOnly}`)?.j;
  const sent = body && typeof body === 'object' && !(body instanceof Blob) ? (body as Record<string, unknown>) : {};
  let result: unknown;
  if (current && typeof current === 'object' && !Array.isArray(current) && !('items' in current)) {
    result = { ...(current as Record<string, unknown>), ...sent };
    if (method === 'PUT' || method === 'PATCH') overlay.set(pathOnly, result);
  } else {
    const now = new Date().toISOString();
    result = { id: newId(), createdAt: now, updatedAt: now, status: 'active', ...sent };
  }
  return json(result, method === 'POST' && !(current && typeof current === 'object') ? 201 : 200);
}

/** URL de un archivo grabado (fotos, logo, imágenes), o null. */
const blobUrls = new Map<string, string>();
export function demoFileUrl(src: string): string | null {
  const u = new URL(src, location.href);
  if (!u.pathname.includes('/api/')) return null;
  const path = u.pathname.slice(u.pathname.indexOf('/api/') + 4) + u.search;
  if (blobUrls.has(path)) return blobUrls.get(path)!;
  const hit = lookup(`GET ${path}`);
  if (!hit || hit.b64 === undefined) return null;
  const url = URL.createObjectURL(fromB64(hit));
  blobUrls.set(path, url);
  return url;
}

function patchImages() {
  const fix = (img: HTMLImageElement) => {
    const src = img.getAttribute('src');
    if (!src || !src.includes('/api/')) return;
    const url = demoFileUrl(src);
    if (url) img.setAttribute('src', url);
  };
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'attributes' && m.target instanceof HTMLImageElement) fix(m.target);
      for (const n of m.addedNodes) {
        if (n instanceof HTMLImageElement) fix(n);
        else if (n instanceof Element) n.querySelectorAll('img').forEach(fix);
      }
    }
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
}

export async function installDemo(): Promise<void> {
  // demo-data.js (script clásico) deja las respuestas en window.__SN_DEMO__.
  const loaded = (window as { __SN_DEMO__?: typeof data }).__SN_DEMO__;
  data = loaded ?? ((await (await fetch(new URL('demo-data.json', document.baseURI))).json()) as typeof data);
  try {
    const saved = sessionStorage.getItem(ROLE_KEY) as DemoRole | null;
    if (saved && saved in data) role = saved;
  } catch {
    /* sin almacenamiento */
  }
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href);
    const at = url.pathname.indexOf('/api/');
    if (url.origin !== location.origin || at < 0) return realFetch(input, init);
    const path = url.pathname.slice(at + 4) + url.search;
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    let body: unknown;
    if (typeof init?.body === 'string') {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = undefined;
      }
    }
    await new Promise((r) => setTimeout(r, method === 'GET' ? 90 : 350));
    return handle(path, method, body);
  };
  patchImages();
}
