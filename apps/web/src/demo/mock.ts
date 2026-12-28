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
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export function demoRole(): DemoRole | null {
  return role;
}

export function setDemoRole(next: DemoRole | null) {
  role = next;
  overlay.clear();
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

async function handle(path: string, method: string, body: unknown): Promise<Response> {
  const key = `${method} ${path}`;
  const pathOnly = path.split('?')[0] ?? path;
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
