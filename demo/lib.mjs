// Ayudas para cargar la demo: API con sesión por persona, SQL con psql y un
// buzón SMTP mínimo para leer los enlaces de invitación.
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';

export const API = process.env.DEMO_API ?? 'http://localhost:3000/api';
export const HOST = process.env.DEMO_HOST ?? 'demo.localhost:5173';
export const PASSWORD = 'Demo12345!';
export const PG = {
  host: process.env.PGHOST ?? 'localhost',
  user: process.env.PGUSER ?? 'sn_owner',
  db: process.env.PGDATABASE ?? 'sistema_nutricional',
  password: process.env.PGPASSWORD ?? 'sn_owner_dev',
};

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const log = (...a) => console.log('·', ...a);

// -----------------------------------------------------------------------------
// Buzón SMTP (en lugar de Mailpit): guarda los correos que manda la API.
// -----------------------------------------------------------------------------
export const mailbox = [];
let smtpServer = null;
export function startSmtp(port = 1025) {
  return new Promise((resolve) => {
    smtpServer = net.createServer((sock) => {
      let buf = '';
      let inData = false;
      let to = [];
      sock.write('220 demo ESMTP\r\n');
      sock.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        let idx;
        while (true) {
          if (inData) {
            idx = buf.indexOf('\r\n.\r\n');
            if (idx < 0) return;
            const raw = buf.slice(0, idx);
            buf = buf.slice(idx + 5);
            inData = false;
            mailbox.push({ to, raw: decodeMail(raw), at: Date.now() });
            to = [];
            sock.write('250 OK\r\n');
            continue;
          }
          idx = buf.indexOf('\r\n');
          if (idx < 0) return;
          const line = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const cmd = line.slice(0, 4).toUpperCase();
          if (cmd === 'EHLO' || cmd === 'HELO') sock.write('250-demo\r\n250 8BITMIME\r\n');
          else if (cmd === 'MAIL') sock.write('250 OK\r\n');
          else if (cmd === 'RCPT') {
            const m = /<([^>]+)>/.exec(line);
            if (m) to.push(m[1].toLowerCase());
            sock.write('250 OK\r\n');
          } else if (cmd === 'DATA') {
            inData = true;
            sock.write('354 End with .\r\n');
          } else if (cmd === 'QUIT') {
            sock.write('221 Bye\r\n');
            sock.end();
          } else sock.write('250 OK\r\n');
        }
      });
      sock.on('error', () => {});
    });
    smtpServer.on('error', (err) => {
      console.warn(`No se pudo abrir el buzón SMTP en ${port}: ${err.message}`);
      smtpServer = null;
      resolve(false);
    });
    smtpServer.listen(port, '127.0.0.1', () => resolve(true));
  });
}
export function stopSmtp() {
  smtpServer?.close();
}
function decodeMail(raw) {
  // Quita el "quoted-printable" para poder leer el enlace.
  return raw.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
export async function waitForToken(email, since) {
  for (let i = 0; i < 60; i++) {
    const mail = [...mailbox].reverse().find((m) => m.to.includes(email.toLowerCase()) && m.at >= since);
    if (mail) {
      const m = /token=([A-Za-z0-9_%-]+)/.exec(mail.raw);
      if (m) return decodeURIComponent(m[1]);
    }
    if (!smtpServer) {
      // Con Mailpit corriendo en el 1025, el correo se lee de su API.
      try {
        const list = await (await fetch(`http://localhost:8025/api/v1/search?query=${encodeURIComponent(`to:${email}`)}&limit=1`)).json();
        const msg = list.messages?.[0];
        if (msg && Date.parse(msg.Created) >= since - 5000) {
          const full = await (await fetch(`http://localhost:8025/api/v1/message/${msg.ID}`)).json();
          const m = /token=([A-Za-z0-9_%-]+)/.exec(full.Text ?? full.HTML ?? '');
          if (m) return decodeURIComponent(m[1]);
        }
      } catch {}
    }
    await sleep(250);
  }
  throw new Error(`No llegó el correo de invitación para ${email}`);
}

// -----------------------------------------------------------------------------
// API
// -----------------------------------------------------------------------------
const sessions = new Map(); // email -> { cookie, info }
let lastCall = 0;
const MIN_GAP_MS = 230; // el límite general de la API es 300 por minuto

/** fetch no deja cambiar el Host; con http.request sí. */
function httpRequest(method, url, headers, payload) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const data = payload === undefined ? undefined : Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
    if (data) headers['Content-Length'] = String(data.length);
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        const setCookie = [res.headers['set-cookie'] ?? []].flat();
        resolve({
          status: res.statusCode,
          ok: res.statusCode >= 200 && res.statusCode < 300,
          text: async () => text,
          headers: { getSetCookie: () => setCookie },
        });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function rawFetch(method, path, { body, cookie, contentType, raw } = {}) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const wait = lastCall + MIN_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    const headers = { Host: HOST, 'User-Agent': 'demo-seed' };
    if (cookie) headers.Cookie = cookie;
    let payload;
    if (raw) {
      payload = raw;
      headers['Content-Type'] = contentType;
    } else if (body !== undefined) {
      payload = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
    }
    const res = await httpRequest(method, API + path, headers, payload);
    if (res.status === 429) {
      await sleep(15_000);
      continue;
    }
    return res;
  }
  throw new Error(`Demasiados intentos: ${method} ${path}`);
}

export async function login(email, password = PASSWORD) {
  const res = await rawFetch('POST', '/auth/login', { body: { email, password } });
  const text = await res.text();
  if (!res.ok) throw new Error(`login ${email}: ${res.status} ${text}`);
  const cookie = (res.headers.getSetCookie?.() ?? [])
    .map((c) => c.split(';')[0])
    .filter((c) => c.startsWith('sn_'))
    .join('; ');
  const info = JSON.parse(text);
  if (info.challenge) throw new Error(`login ${email}: pide segundo factor`);
  sessions.set(email, { cookie, info });
  return info;
}

export function sessionOf(email) {
  return sessions.get(email)?.info;
}

export class ApiFailure extends Error {
  constructor(method, path, status, body) {
    super(`${method} ${path} → ${status}: ${typeof body === 'string' ? body : JSON.stringify(body)}`);
    this.status = status;
    this.body = body;
  }
}

/** Llamada a la API como `email`. Vuelve a iniciar sesión si venció. */
export async function api(email, method, path, body, opts = {}) {
  if (!sessions.has(email)) await login(email);
  for (let attempt = 0; attempt < 2; attempt++) {
    const s = sessions.get(email);
    const res = await rawFetch(method, path, { body, cookie: s.cookie, ...opts });
    if (res.status === 401 && attempt === 0) {
      await login(email);
      continue;
    }
    const text = await res.text();
    let data = text;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {}
    if (!res.ok) {
      if (opts.allow?.includes(res.status)) return { __status: res.status, ...(typeof data === 'object' ? data : {}) };
      throw new ApiFailure(method, path, res.status, data);
    }
    return data;
  }
}

export async function publicApi(method, path, body) {
  const res = await rawFetch(method, path, { body });
  const text = await res.text();
  if (!res.ok) throw new ApiFailure(method, path, res.status, text);
  return text ? JSON.parse(text) : null;
}

// -----------------------------------------------------------------------------
// SQL con psql (como sn_owner)
// -----------------------------------------------------------------------------
export function sql(query, { json = false } = {}) {
  const out = execFileSync('psql', ['-h', PG.host, '-U', PG.user, '-d', PG.db, '-v', 'ON_ERROR_STOP=1', '-q', '-At', '-c', query], {
    env: { ...process.env, PGPASSWORD: PG.password },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (json) {
    const line = out.trim();
    return line ? JSON.parse(line) : null;
  }
  return out.trim();
}
export function sqlFile(file) {
  return execFileSync('psql', ['-h', PG.host, '-U', PG.user, '-d', PG.db, '-v', 'ON_ERROR_STOP=1', '-q', '-f', file], {
    env: { ...process.env, PGPASSWORD: PG.password },
    encoding: 'utf8',
  });
}
/** Escapa un texto para SQL. */
export const q = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);

// -----------------------------------------------------------------------------
// Fechas (Costa Rica, UTC-6, sin horario de verano)
// -----------------------------------------------------------------------------
export const TODAY = process.env.DEMO_TODAY ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Costa_Rica' }).format(new Date());
export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const day = (n) => addDays(TODAY, n);
/** Instante ISO de una fecha y hora de Costa Rica. */
export const cr = (date, time = '09:00') => `${date}T${time}:00-06:00`;
export function weekday(date) {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7; // 0 = lunes
}
export function mondayOf(date) {
  return addDays(date, -weekday(date));
}
// Máscara de días: lunes = 1 ... domingo = 64
export const DAYS = { lun: 1, mar: 2, mie: 4, jue: 8, vie: 16, sab: 32, dom: 64, todos: 127, habiles: 31 };

/** Pseudoaleatorio estable (misma semilla, mismos datos en cada corrida). */
export function rng(seed) {
  let s = 0;
  for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
