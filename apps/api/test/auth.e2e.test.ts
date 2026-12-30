import type { INestApplication } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { provisionOrganization } from '../src/database/scripts/fixtures';
import { memberships, organizations } from '../src/database/schema';
import { AuthService } from '../src/modules/auth/auth.service';
import { browser, cookiesOf, createTestApp, db, outbox, uniq } from './app';

const PASSWORD = 'Prueba12345';

describe('Ingreso y sesiones', () => {
  let app: INestApplication;
  let slug: string;
  let ids: Awaited<ReturnType<typeof provisionOrganization>>;
  const owner = { email: '', firstName: 'Ana', lastName: 'Duarte', password: PASSWORD };
  const client = { email: '', firstName: 'Carlos', lastName: 'Rojas', password: PASSWORD };

  beforeAll(async () => {
    app = await createTestApp();
    slug = uniq('org');
    owner.email = `${slug}-duena@prueba.test`;
    client.email = `${slug}-cliente@prueba.test`;
    ids = await provisionOrganization(app, { slug, name: 'Clínica Prueba', owner, client });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('responde la salud de la API', async () => {
    const res = await browser(app, slug).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('muestra los datos públicos de la organización del subdominio', async () => {
    const res = await browser(app, slug).get('/public/organization');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ slug, name: 'Clínica Prueba', status: 'active' });
    const missing = await browser(app, 'no-existe').get('/public/organization');
    expect(missing.status).toBe(404);
  });

  it('pide sesión en rutas privadas', async () => {
    const res = await browser(app, slug).get('/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('unauthenticated');
  });

  it('ingresa al dueño con su perfil de equipo y sus permisos', async () => {
    const b = browser(app, slug);
    const res = await b.post('/auth/login', { email: owner.email.toUpperCase(), password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ kind: 'member', availableKinds: ['member'], membership: { roleKey: 'owner' } });
    expect(res.body.permissions).toContain('organization.manage');
    const cookies = cookiesOf(res);
    expect(cookies.sn_at).toBeTruthy();
    expect(cookies.sn_rt).toBeTruthy();
    expect(res.headers['set-cookie']!.toString()).toMatch(/HttpOnly/);

    const me = await b.get('/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(owner.email);
    expect(me.body.features).toEqual({ ai: true });
  });

  it('ingresa al cliente a su portal sin permisos de equipo', async () => {
    const res = await browser(app, slug).post('/auth/login', { email: client.email, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ kind: 'client', client: { id: ids.clientId }, permissions: [] });
  });

  it('rechaza una contraseña equivocada sin decir si el correo existe', async () => {
    const wrong = await browser(app, slug).post('/auth/login', { email: owner.email, password: 'Incorrecta123' });
    const unknown = await browser(app, slug).post('/auth/login', { email: 'nadie@prueba.test', password: 'Incorrecta123' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('no deja entrar a una cuenta en otra organización', async () => {
    const other = uniq('otra');
    await provisionOrganization(app, {
      slug: other,
      name: 'Otra Clínica',
      owner: { email: `${other}@prueba.test`, firstName: 'Otra', lastName: 'Dueña', password: PASSWORD },
    });
    const res = await browser(app, other).post('/auth/login', { email: owner.email, password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('no_access_to_organization');
  });

  it('valida el formato de los datos', async () => {
    const res = await browser(app, slug).post('/auth/login', { email: 'no-es-correo', password: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('validation_failed');
    expect(res.body.error.fields.email).toBeTruthy();
  });

  it('rota el token de renovación y cierra todo si se reutiliza uno viejo', async () => {
    const b = browser(app, slug);
    const login = await b.post('/auth/login', { email: owner.email, password: PASSWORD });
    const firstRefresh = cookiesOf(login).sn_rt!;

    const r1 = await b.post('/auth/refresh');
    expect(r1.status).toBe(200);
    const secondRefresh = cookiesOf(r1).sn_rt!;
    expect(secondRefresh).not.toBe(firstRefresh);

    // Dentro de los 30 s de gracia: se rechaza sin cerrar las demás sesiones.
    const graceful = await browser(app, slug).agent
      .post('/api/auth/refresh')
      .set('Host', `${slug}.localhost`)
      .set('Cookie', `sn_rt=${firstRefresh}`);
    expect(graceful.status).toBe(401);
    expect((await b.post('/auth/refresh')).status).toBe(200);

    // Fuera de la gracia: se toma como token robado y se cierran todas las sesiones.
    await db(app).asSystem((tx) =>
      tx.execute(sql`UPDATE user_sessions SET revoked_at = now() - interval '5 minutes' WHERE replaced_by IS NOT NULL`),
    );
    const reuse = await browser(app, slug).agent
      .post('/api/auth/refresh')
      .set('Host', `${slug}.localhost`)
      .set('Cookie', `sn_rt=${firstRefresh}`);
    expect(reuse.status).toBe(401);
    expect((await b.post('/auth/refresh')).status).toBe(401);
  });

  it('no renueva una sesión desde otro subdominio', async () => {
    const b = browser(app, slug);
    const login = await b.post('/auth/login', { email: owner.email, password: PASSWORD });
    const res = await browser(app, 'otra-org').agent
      .post('/api/auth/refresh')
      .set('Host', 'otra-org.localhost')
      .set('Cookie', `sn_rt=${cookiesOf(login).sn_rt}`);
    expect(res.status).toBe(401);
  });

  it('cierra la sesión', async () => {
    const b = browser(app, slug);
    await b.post('/auth/login', { email: owner.email, password: PASSWORD });
    const out = await b.post('/auth/logout');
    expect(out.status).toBe(204);
    expect((await b.post('/auth/refresh')).status).toBe(401);
  });

  it('bloquea la cuenta tras 5 intentos fallidos', async () => {
    const s = uniq('lock');
    const email = `${s}@prueba.test`;
    await provisionOrganization(app, { slug: s, name: 'Bloqueo', owner: { email, firstName: 'B', lastName: 'B', password: PASSWORD } });
    const b = browser(app, s);
    for (let i = 0; i < 5; i++) {
      expect((await b.post('/auth/login', { email, password: 'Incorrecta123' })).status).toBe(401);
    }
    // Con una contraseña equivocada no se nota el bloqueo: responde igual que un correo que no existe.
    const wrong = await b.post('/auth/login', { email, password: 'Incorrecta123' });
    const unknown = await b.post('/auth/login', { email: `${uniq('nadie')}@prueba.test`, password: 'Incorrecta123' });
    expect(wrong.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
    const locked = await b.post('/auth/login', { email, password: PASSWORD });
    expect(locked.status).toBe(403);
    expect(locked.body.error.code).toBe('account_locked');

    // El bloqueo es de esa dirección (D170): desde otra, la dueña entra igual.
    const auth = app.get(AuthService);
    const elsewhere = await auth.login(email, PASSWORD, { hostname: `${s}.localhost`, ip: '203.0.113.7' });
    expect('sessionId' in elsewhere || 'mfa' in elsewhere).toBe(true);
  });

  it('bloquea la cuenta entera solo con muchos fallos desde varias direcciones', async () => {
    const s = uniq('lockall');
    const email = `${s}@prueba.test`;
    await provisionOrganization(app, { slug: s, name: 'Bloqueo total', owner: { email, firstName: 'B', lastName: 'B', password: PASSWORD } });
    const auth = app.get(AuthService);
    const meta = (n: number) => ({ hostname: `${s}.localhost`, ip: `198.51.100.${n}` });
    // 30 fallos repartidos en 7 direcciones (ninguna llega a 5): la cuenta se bloquea.
    for (let i = 0; i < 30; i++) await expect(auth.login(email, 'Incorrecta123', meta(i % 7))).rejects.toMatchObject({ status: 401 });
    await expect(auth.login(email, PASSWORD, meta(99))).rejects.toMatchObject({ status: 403 });
  });

  it('restablece la contraseña con el enlace del correo y cierra las sesiones', async () => {
    const b = browser(app, slug);
    await b.post('/auth/login', { email: owner.email, password: PASSWORD });

    const before = outbox(app).length;
    const forgot = await browser(app, slug).post('/auth/forgot-password', { email: owner.email });
    expect(forgot.status).toBe(202);
    const unknown = await browser(app, slug).post('/auth/forgot-password', { email: 'nadie@prueba.test' });
    expect(unknown.status).toBe(202);
    expect(unknown.body).toEqual(forgot.body);
    expect(outbox(app).length).toBe(before + 1);

    const mail = outbox(app).at(-1)!;
    expect(mail.to).toBe(owner.email);
    const token = /restablecer\?token=([\w-]+)/.exec(mail.text)?.[1];
    expect(token).toBeTruthy();

    const weak = await browser(app, slug).post('/auth/reset-password', { token, password: 'corta' });
    expect(weak.status).toBe(400);

    const newPassword = 'NuevaClave2026';
    const reset = await browser(app, slug).post('/auth/reset-password', { token, password: newPassword });
    expect(reset.status).toBe(204);
    expect((await browser(app, slug).post('/auth/reset-password', { token, password: newPassword })).status).toBe(400);

    expect((await b.post('/auth/refresh')).status).toBe(401);
    expect((await browser(app, slug).post('/auth/login', { email: owner.email, password: PASSWORD })).status).toBe(401);
    expect((await browser(app, slug).post('/auth/login', { email: owner.email, password: newPassword })).status).toBe(200);
    owner.password = newPassword;
  });

  it('corta el acceso en la siguiente petición si se desactiva al miembro', async () => {
    const s = uniq('baja');
    const nutri = { email: `${s}-nutri@prueba.test`, firstName: 'N', lastName: 'N', password: PASSWORD };
    const created = await provisionOrganization(app, {
      slug: s,
      name: 'Baja',
      owner: { email: `${s}@prueba.test`, firstName: 'D', lastName: 'D', password: PASSWORD },
      nutritionist: nutri,
    });
    const b = browser(app, s);
    expect((await b.post('/auth/login', { email: nutri.email, password: PASSWORD })).status).toBe(200);
    expect((await b.get('/auth/me')).status).toBe(200);
    await db(app).asSystem((tx) =>
      tx.update(memberships).set({ status: 'disabled' }).where(eq(memberships.userId, created.nutritionistId!)),
    );
    expect((await b.get('/auth/me')).status).toBe(401);
  });

  it('no tiene prueba que venza y bloquea a todos cuando el proveedor suspende', async () => {
    const s = uniq('susp');
    const email = `${s}@prueba.test`;
    const nutri = { email: `nutri-${s}@prueba.test`, firstName: 'N', lastName: 'N', password: PASSWORD };
    const created = await provisionOrganization(app, {
      slug: s,
      name: 'Suspendida',
      owner: { email, firstName: 'S', lastName: 'S', password: PASSWORD },
      nutritionist: nutri,
    });
    const b = browser(app, s);
    expect((await b.post('/auth/login', { email, password: PASSWORD })).status).toBe(200);
    const nb = browser(app, s);
    expect((await nb.post('/auth/login', { email: nutri.email, password: PASSWORD })).status).toBe(200);

    // Sin prueba (D139): una fecha vieja de fin de prueba no detiene nada.
    await db(app).asSystem((tx) =>
      tx.update(organizations).set({ status: 'trial', trialEndsAt: sql`now() - interval '1 day'` }).where(eq(organizations.id, created.orgId)),
    );
    const me = await b.get('/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.organization).not.toHaveProperty('restricted');
    expect(me.body.organization).not.toHaveProperty('trialEndsAt');
    expect((await b.get('/clients')).status).toBe(200);
    expect(me.body.permissions).not.toContain('billing.manage');

    // Una suspensión del proveedor, por el motivo que sea, deja fuera a todos.
    await db(app).asSystem((tx) =>
      tx.update(organizations).set({ status: 'suspended', suspensionReason: 'non_payment' }).where(eq(organizations.id, created.orgId)),
    );
    for (const who of [b, nb]) {
      const res = await who.get('/auth/me');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('organization_suspended');
    }
    const login = await browser(app, s).post('/auth/login', { email, password: PASSWORD });
    expect(login.status).toBe(403);
    expect(login.body.error.code).toBe('organization_suspended');
  });

});
