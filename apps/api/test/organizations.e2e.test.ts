import type { INestApplication } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { organizationUsage, organizations } from '../src/database/schema';
import { browser, createTestApp, db, lastMailTo, tokenFromMail, uniq } from './app';

const PASSWORD = 'Prueba12345';
// PNG de 1x1 píxel.
const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex',
);

type Browser = ReturnType<typeof browser>;

async function signup(app: INestApplication, slug: string, email: string, password = PASSWORD) {
  return request(app.getHttpServer())
    .post('/api/public/signup')
    .set('Host', 'localhost')
    .send({ organizationName: `Clínica ${slug}`, slug, firstName: 'Ana', lastName: 'Duarte', email, password });
}

async function login(app: INestApplication, slug: string, email: string, password = PASSWORD): Promise<Browser> {
  const b = browser(app, slug);
  const res = await b.post('/auth/login', { email, password });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return b;
}

/** Invita, acepta con contraseña y devuelve la sesión de la persona invitada. */
async function inviteAndAccept(app: INestApplication, owner: Browser, slug: string, roleKey: string, email: string): Promise<{ b: Browser; membershipId: string }> {
  const roles = await owner.get('/roles');
  const role = roles.body.find((r: { key: string }) => r.key === roleKey);
  const inv = await owner.post('/members/invitations', { email, firstName: 'Laura', lastName: 'Mora', roleId: role.id, specialtyCode: 'nutrition' });
  expect(inv.status, JSON.stringify(inv.body)).toBe(201);
  const b = browser(app, slug);
  const acc = await b.post('/auth/accept-invitation', { token: tokenFromMail(lastMailTo(app, email).text), password: PASSWORD });
  expect(acc.status, JSON.stringify(acc.body)).toBe(200);
  return { b, membershipId: inv.body.membershipId };
}

async function usage(app: INestApplication, slug: string) {
  return db(app).asSystem(async (tx) => {
    const [row] = await tx
      .select({ professionals: organizationUsage.professionals, activeClients: organizationUsage.activeClients, orgId: organizations.id })
      .from(organizations)
      .innerJoin(organizationUsage, eq(organizationUsage.organizationId, organizations.id))
      .where(eq(organizations.slug, slug));
    return row!;
  });
}

/**
 * Sin prueba ni cobro (D139) una organización no tiene plan ni límites. Los
 * topes siguen en la base para cuando el proveedor asigne un plan: estas
 * pruebas le dan el plan «solo» (1 profesional, 60 clientes activos) un rato.
 */
async function withPlan<T>(app: INestApplication, orgId: string, code: string, run: () => Promise<T>): Promise<T> {
  await db(app).asSystem((tx) =>
    tx.execute(sql`
      INSERT INTO subscriptions (organization_id, plan_id, status, price, currency)
      SELECT ${orgId}, id, 'active', price_monthly, currency FROM plans WHERE code = ${code}`),
  );
  try {
    return await run();
  } finally {
    await db(app).asSystem((tx) =>
      tx.execute(sql`UPDATE subscriptions SET status = 'cancelled', cancelled_at = now() WHERE organization_id = ${orgId} AND status = 'active'`),
    );
  }
}

describe('Registro de organizaciones', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app?.close();
  });

  it('crea la organización activa, sin prueba ni plan, con su dueña y envía el correo de bienvenida', async () => {
    const slug = uniq('reg');
    const email = `${slug}@prueba.test`;
    const res = await signup(app, slug, email);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.organization).toMatchObject({ slug, name: `Clínica ${slug}` });
    expect(res.body.loginUrl).toBe(`http://${slug}.localhost:5173`);
    expect(res.body.organization).not.toHaveProperty('trialEndsAt');

    const b = await login(app, slug, email);
    const me = await b.get('/auth/me');
    expect(me.body).toMatchObject({ kind: 'member', membership: { roleKey: 'owner' } });
    expect((await usage(app, slug)).professionals).toBe(1);
    const state = await db(app).asSystem(
      async (tx) =>
        (
          await tx.execute<{ status: string; trialEndsAt: string | null; subs: number }>(sql`
            SELECT o.status, o.trial_ends_at AS "trialEndsAt",
                   (SELECT count(*)::int FROM subscriptions s WHERE s.organization_id = o.id) AS subs
              FROM organizations o WHERE o.slug = ${slug}`)
        ).rows[0]!,
    );
    expect(state).toEqual({ status: 'active', trialEndsAt: null, subs: 0 });

    const mail = lastMailTo(app, email);
    expect(mail.text).toContain('/verificar-correo?token=');
    const verify = await b.post('/auth/verify-email', { token: tokenFromMail(mail.text) });
    expect(verify.status).toBe(204);
    const again = await b.post('/auth/verify-email', { token: tokenFromMail(mail.text) });
    expect(again.status).toBe(400);
  });

  it('dice si la dirección es la de la plataforma, donde se abre el registro', async () => {
    const platform = await request(app.getHttpServer()).get('/api/public/platform').set('Host', 'localhost');
    expect(platform.body).toEqual({ isPlatformHost: true, signupOpen: true });
    const orgHost = await request(app.getHttpServer()).get('/api/public/platform').set('Host', 'demo.localhost');
    expect(orgHost.body).toEqual({ isPlatformHost: false, signupOpen: false });
  });

  it('rechaza direcciones reservadas, inválidas o en uso', async () => {
    const slug = uniq('dup');
    expect((await signup(app, slug, `${slug}@prueba.test`)).status).toBe(201);
    const taken = await signup(app, slug, `${slug}-otra@prueba.test`);
    expect(taken.status).toBe(409);
    expect(taken.body.error.fields.slug).toBeTruthy();
    expect((await signup(app, 'admin', `${slug}-3@prueba.test`)).status).toBe(400);
    expect((await signup(app, '-mal-', `${slug}-4@prueba.test`)).status).toBe(400);

    const avail = await request(app.getHttpServer()).get(`/api/public/slug-availability?slug=${slug}`).set('Host', 'localhost');
    expect(avail.body).toMatchObject({ available: false });
    const free = await request(app.getHttpServer()).get(`/api/public/slug-availability?slug=${slug}-libre`).set('Host', 'localhost');
    expect(free.body).toMatchObject({ available: true });
  });

  it('una cuenta existente solo abre otra organización con su contraseña', async () => {
    const slug = uniq('dos');
    const email = `${slug}@prueba.test`;
    expect((await signup(app, slug, email)).status).toBe(201);
    const wrong = await signup(app, `${slug}-b`, email, 'OtraClave98765');
    expect(wrong.status).toBe(409);
    expect(wrong.body.error.fields.email).toBeTruthy();
    const ok = await signup(app, `${slug}-c`, email);
    expect(ok.status).toBe(201);
    await login(app, `${slug}-c`, email);
  });
});

describe('Equipo, invitaciones y roles', () => {
  let app: INestApplication;
  let slug: string;
  let ownerEmail: string;
  let owner: Browser;

  beforeAll(async () => {
    app = await createTestApp();
    slug = uniq('eq');
    ownerEmail = `${slug}-duena@prueba.test`;
    expect((await signup(app, slug, ownerEmail)).status).toBe(201);
    owner = await login(app, slug, ownerEmail);
  });
  afterAll(async () => {
    await app?.close();
  });

  it('invita a una nutricionista, que acepta, elige contraseña y queda con sesión', async () => {
    const email = `${slug}-nutri@prueba.test`;
    const roles = await owner.get('/roles');
    expect(roles.status).toBe(200);
    expect(roles.body.map((r: { key: string }) => r.key)).toEqual(['owner', 'nutritionist', 'trainer', 'assistant']);
    const nutriRole = roles.body.find((r: { key: string }) => r.key === 'nutritionist');

    const inv = await owner.post('/members/invitations', { email, firstName: 'Laura', lastName: 'Mora', roleId: nutriRole.id });
    expect(inv.status).toBe(201);
    const list = await owner.get('/members');
    expect(list.body.find((m: { email: string }) => m.email === email)).toMatchObject({ status: 'invited', role: { key: 'nutritionist' } });

    // Sin aceptar, no puede entrar.
    const token = tokenFromMail(lastMailTo(app, email).text);
    const guest = browser(app, slug);
    const info = await guest.get(`/auth/invitation?token=${encodeURIComponent(token)}`);
    expect(info.body).toMatchObject({ kind: 'member', email, needsPassword: true });
    // El enlace no sirve en otra organización.
    const elsewhere = await browser(app, 'otra-org').get(`/auth/invitation?token=${encodeURIComponent(token)}`);
    expect(elsewhere.status).toBe(400);

    const noPass = await guest.post('/auth/accept-invitation', { token });
    expect(noPass.status).toBe(400);
    const acc = await guest.post('/auth/accept-invitation', { token, password: PASSWORD });
    expect(acc.status).toBe(200);
    expect(acc.body.session).toMatchObject({ kind: 'member', membership: { roleKey: 'nutritionist' } });
    expect((await guest.get('/auth/me')).status).toBe(200);
    expect((await guest.post('/auth/accept-invitation', { token, password: PASSWORD })).status).toBe(400);
    // Libera el cupo para las siguientes pruebas (la prueba permite 3 profesionales).
    expect((await owner.patch(`/members/${inv.body.membershipId}`, { status: 'disabled' })).status).toBe(200);
  });

  it('una cuenta con contraseña confirmada acepta sin elegir otra y entra con la suya', async () => {
    const otherSlug = uniq('ext');
    const email = `${otherSlug}@prueba.test`;
    expect((await signup(app, otherSlug, email)).status).toBe(201);
    const verify = lastMailTo(app, email);
    await browser(app, otherSlug).post('/auth/verify-email', { token: tokenFromMail(verify.text) });

    const roles = await owner.get('/roles');
    const trainer = roles.body.find((r: { key: string }) => r.key === 'trainer');
    const inv = await owner.post('/members/invitations', { email, firstName: 'Ana', lastName: 'Duarte', roleId: trainer.id });
    expect(inv.status).toBe(201);
    const token = tokenFromMail(lastMailTo(app, email).text);
    const guest = browser(app, slug);
    expect((await guest.get(`/auth/invitation?token=${encodeURIComponent(token)}`)).body.needsPassword).toBe(false);
    const acc = await guest.post('/auth/accept-invitation', { token });
    expect(acc.status).toBe(200);
    expect(acc.body.session).toBeNull();
    await login(app, slug, email);
    expect((await owner.patch(`/members/${inv.body.membershipId}`, { status: 'disabled' })).status).toBe(200);
  });

  it('una cuenta que nunca confirmó su correo debe elegir contraseña nueva al aceptar (evita robos de cuenta)', async () => {
    const otherSlug = uniq('sinv');
    const email = `${otherSlug}@prueba.test`;
    // Alguien registró una organización con este correo y nunca lo confirmó.
    expect((await signup(app, otherSlug, email, 'ClaveDelIntruso1')).status).toBe(201);
    const roles = await owner.get('/roles');
    const assistant = roles.body.find((r: { key: string }) => r.key === 'assistant');
    const inv = await owner.post('/members/invitations', { email, firstName: 'Eva', lastName: 'Solís', roleId: assistant.id });
    expect(inv.status).toBe(201);
    const token = tokenFromMail(lastMailTo(app, email).text);
    const guest = browser(app, slug);
    expect((await guest.get(`/auth/invitation?token=${encodeURIComponent(token)}`)).body.needsPassword).toBe(true);
    expect((await guest.post('/auth/accept-invitation', { token, password: PASSWORD })).status).toBe(200);
    // La contraseña anterior ya no sirve.
    expect((await browser(app, slug).post('/auth/login', { email, password: 'ClaveDelIntruso1' })).status).toBe(401);
    expect((await owner.patch(`/members/${inv.body.membershipId}`, { status: 'disabled' })).status).toBe(200);
  });

  it('cuida las reglas del equipo: nadie se desactiva a sí mismo y siempre queda una dueña', async () => {
    const me = await owner.get('/auth/me');
    const myId = me.body.membership.id;
    const self = await owner.patch(`/members/${myId}`, { status: 'disabled' });
    expect(self.status).toBe(403);

    const { b: nutri, membershipId } = await inviteAndAccept(app, owner, slug, 'nutritionist', `${slug}-n2@prueba.test`);
    // Sin members.manage no puede cambiar a nadie.
    expect((await nutri.patch(`/members/${myId}`, { status: 'disabled' })).status).toBe(403);
    expect((await nutri.get('/members')).status).toBe(200);

    // La dueña la desactiva: pierde el acceso en la siguiente petición.
    const dis = await owner.patch(`/members/${membershipId}`, { status: 'disabled' });
    expect(dis.status).toBe(200);
    expect(dis.body.status).toBe('disabled');
    expect((await nutri.get('/auth/me')).status).toBe(401);
    const back = await owner.patch(`/members/${membershipId}`, { status: 'active' });
    expect(back.body.status).toBe('active');
  });

  it('crea roles propios sin poder dar permisos que no tiene y no toca el rol de dueña', async () => {
    const created = await owner.post('/roles', { name: 'Recepción', permissions: ['clients.read', 'clients.all'] });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ key: 'custom_recepcion', isSystem: false, permissions: ['clients.read', 'clients.all'] });
    const roles = await owner.get('/roles');
    const ownerRole = roles.body.find((r: { key: string }) => r.key === 'owner');
    expect((await owner.put(`/roles/${ownerRole.id}`, { name: 'Dueño', permissions: [] })).status).toBe(403);
    const upd = await owner.put(`/roles/${created.body.id}`, { name: 'Recepción', permissions: ['clients.read'] });
    expect(upd.body.permissions).toEqual(['clients.read']);
    expect((await owner.delete(`/roles/${created.body.id}`)).status).toBe(204);
    const nutriRole = roles.body.find((r: { key: string }) => r.key === 'nutritionist');
    expect((await owner.delete(`/roles/${nutriRole.id}`)).status).toBe(403);
  });

  it('respeta el máximo de profesionales del plan con los contadores', async () => {
    const before = await usage(app, slug);
    const roles = await owner.get('/roles');
    const trainer = roles.body.find((r: { key: string }) => r.key === 'trainer');
    await withPlan(app, before.orgId, 'solo', async () => {
      // Con el plan «solo» (1 profesional) y el contador ya en 1, no entra nadie más.
      await db(app).asSystem((tx) => tx.update(organizationUsage).set({ professionals: 1 }).where(eq(organizationUsage.organizationId, before.orgId)));
      const res = await owner.post('/members/invitations', { email: `${slug}-tope@prueba.test`, firstName: 'Tope', lastName: 'Plan', roleId: trainer.id });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('plan_limit_reached');
      // El intento fallido no dejó la cuenta creada a medias.
      const again = await db(app).asSystem((tx) => tx.execute(sql`SELECT 1 FROM users WHERE email = ${`${slug}-tope@prueba.test`}`));
      expect(again.rows.length).toBe(0);
    });
    await db(app).asSystem((tx) => tx.update(organizationUsage).set({ professionals: before.professionals }).where(eq(organizationUsage.organizationId, before.orgId)));
  });
});

describe('Clientes', () => {
  let app: INestApplication;
  let slug: string;
  let owner: Browser;
  let nutri: Browser;
  let nutriMembership: string;

  beforeAll(async () => {
    app = await createTestApp();
    slug = uniq('cli');
    const email = `${slug}-duena@prueba.test`;
    expect((await signup(app, slug, email)).status).toBe(201);
    owner = await login(app, slug, email);
    const n = await inviteAndAccept(app, owner, slug, 'nutritionist', `${slug}-nutri@prueba.test`);
    nutri = n.b;
    nutriMembership = n.membershipId;
  });
  afterAll(async () => {
    await app?.close();
  });

  it('crea clientes con número de expediente consecutivo y cuenta los activos', async () => {
    const a = await owner.post('/clients', { firstName: 'José', lastName: 'Álvarez', email: `${slug}-jose@prueba.test`, sex: 'male', birthDate: '1990-04-02' });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect(a.body).toMatchObject({ code: '00001', status: 'active', hasPortalAccess: false });
    const b = await owner.post('/clients', { firstName: 'María', lastName: 'Brenes' });
    expect(b.body.code).toBe('00002');
    expect((await usage(app, slug)).activeClients).toBe(2);
    const dup = await owner.post('/clients', { firstName: 'Otro', lastName: 'José', email: `${slug}-jose@prueba.test` });
    expect(dup.status).toBe(409);
    expect(dup.body.error.fields.email).toBeTruthy();
    const future = await owner.post('/clients', { firstName: 'X', lastName: 'Y', birthDate: '2999-01-01' });
    expect(future.status).toBe(400);
  });

  it('busca sin tildes y pagina por cursor', async () => {
    for (const [first, last] of [['Ana', 'Castro'], ['Luis', 'Díaz'], ['Sofía', 'Esquivel']]) {
      expect((await owner.post('/clients', { firstName: first, lastName: last })).status).toBe(201);
    }
    const found = await owner.get('/clients?q=alvarez');
    expect(found.body.items.map((c: { lastName: string }) => c.lastName)).toEqual(['Álvarez']);
    const byCode = await owner.get('/clients?q=00002');
    expect(byCode.body.items[0].lastName).toBe('Brenes');

    const p1 = await owner.get('/clients?limit=2');
    expect(p1.body.items.map((c: { lastName: string }) => c.lastName)).toEqual(['Álvarez', 'Brenes']);
    expect(p1.body.nextCursor).toBeTruthy();
    const p2 = await owner.get(`/clients?limit=2&cursor=${p1.body.nextCursor}`);
    expect(p2.body.items.map((c: { lastName: string }) => c.lastName)).toEqual(['Castro', 'Díaz']);
    const p3 = await owner.get(`/clients?limit=2&cursor=${p2.body.nextCursor}`);
    expect(p3.body.items.map((c: { lastName: string }) => c.lastName)).toEqual(['Esquivel']);
    expect(p3.body.nextCursor).toBeNull();
    expect((await owner.get('/clients?cursor=basura')).status).toBe(400);
  });

  it('la nutricionista solo ve a sus clientes; la dueña ve a todos', async () => {
    const mine = await nutri.post('/clients', { firstName: 'Pablo', lastName: 'Zúñiga', primaryMembershipId: null });
    expect(mine.status).toBe(201);
    // Sin clients.all, queda como su profesional principal aunque pida otra cosa.
    expect(mine.body.primaryMembershipId).toBe(nutriMembership);
    expect(mine.body.careTeam).toEqual([expect.objectContaining({ membershipId: nutriMembership, role: 'primary' })]);

    const list = await nutri.get('/clients');
    expect(list.body.items.map((c: { lastName: string }) => c.lastName)).toEqual(['Zúñiga']);
    const others = await owner.get('/clients?q=brenes');
    const brenes = others.body.items[0];
    expect((await nutri.get(`/clients/${brenes.id}`)).status).toBe(404);
    expect((await nutri.patch(`/clients/${brenes.id}`, { phone: '8888-8888' })).status).toBe(404);

    // La dueña la suma al equipo de atención: ahora sí la ve.
    const add = await owner.post(`/clients/${brenes.id}/care-team`, { membershipId: nutriMembership });
    expect(add.status).toBe(201);
    expect((await nutri.get(`/clients/${brenes.id}`)).status).toBe(200);
    // Pero no puede cambiar el profesional principal.
    expect((await nutri.patch(`/clients/${brenes.id}`, { primaryMembershipId: nutriMembership })).status).toBe(403);
    await owner.delete(`/clients/${brenes.id}/care-team/${nutriMembership}`);
    expect((await nutri.get(`/clients/${brenes.id}`)).status).toBe(404);
    expect((await owner.get('/clients')).body.items.length).toBeGreaterThanOrEqual(6);
  });

  it('archiva sin borrar, deja de contar y se puede restaurar', async () => {
    const c = await owner.post('/clients', { firstName: 'Temporal', lastName: 'Archivo' });
    const before = (await usage(app, slug)).activeClients;
    const arch = await owner.post(`/clients/${c.body.id}/archive`);
    expect(arch.body).toMatchObject({ status: 'archived' });
    expect(arch.body.archivedAt).toBeTruthy();
    expect((await usage(app, slug)).activeClients).toBe(before - 1);
    expect((await owner.get('/clients?q=temporal')).body.items).toHaveLength(0);
    expect((await owner.get('/clients?q=temporal&status=archived')).body.items).toHaveLength(1);
    expect((await owner.patch(`/clients/${c.body.id}`, { phone: '1' })).status).toBe(409);
    // La nutricionista no tiene ese cliente: no puede restaurarlo.
    expect((await nutri.post(`/clients/${c.body.id}/restore`)).status).toBe(404);
    const rest = await owner.post(`/clients/${c.body.id}/restore`);
    expect(rest.body).toMatchObject({ status: 'active', archivedAt: null });
    expect((await usage(app, slug)).activeClients).toBe(before);
  });

  it('respeta el máximo de clientes activos del plan', async () => {
    const u = await usage(app, slug);
    await db(app).asSystem((tx) => tx.update(organizationUsage).set({ activeClients: 60 }).where(eq(organizationUsage.organizationId, u.orgId)));
    await withPlan(app, u.orgId, 'solo', async () => {
      const res = await owner.post('/clients', { firstName: 'Uno', lastName: 'Demás' });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('plan_limit_reached');
      // Un prospecto también cuenta; uno "de alta" no.
      const discharged = await owner.post('/clients', { firstName: 'Ya', lastName: 'Terminó', status: 'discharged' });
      expect(discharged.status).toBe(201);
    });
    // Sin plan no hay tope: el mismo contador ya no detiene a nadie.
    const free = await owner.post('/clients', { firstName: 'Sin', lastName: 'Tope' });
    expect(free.status, JSON.stringify(free.body)).toBe(201);
    await db(app).asSystem((tx) => tx.update(organizationUsage).set({ activeClients: u.activeClients }).where(eq(organizationUsage.organizationId, u.orgId)));
  });

  it('valida y guarda los campos propios del expediente', async () => {
    const def = await owner.post('/custom-fields', { key: 'objetivo', label: 'Objetivo', fieldType: 'select', options: ['Bajar de peso', 'Ganar masa'], isRequired: true });
    expect(def.status, JSON.stringify(def.body)).toBe(201);
    expect((await nutri.post('/custom-fields', { key: 'x', label: 'X', fieldType: 'text' })).status).toBe(403);
    expect((await owner.post('/custom-fields', { key: 'objetivo', label: 'Otro', fieldType: 'text' })).status).toBe(409);
    await owner.post('/custom-fields', { key: 'horas_sueno', label: 'Horas de sueño', fieldType: 'number' });

    const missing = await owner.post('/clients', { firstName: 'Con', lastName: 'Campos' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.fields['customFields.objetivo']).toBeTruthy();
    const bad = await owner.post('/clients', { firstName: 'Con', lastName: 'Campos', customFields: { objetivo: 'Volar' } });
    expect(bad.status).toBe(400);
    const ok = await owner.post('/clients', { firstName: 'Con', lastName: 'Campos', customFields: { objetivo: 'Ganar masa', horas_sueno: '7,5', inventado: 1 } });
    expect(ok.status).toBe(201);
    expect(ok.body.customFields).toEqual({ objetivo: 'Ganar masa', horas_sueno: 7.5 });
    const upd = await owner.patch(`/clients/${ok.body.id}`, { customFields: { horas_sueno: '' } });
    expect(upd.body.customFields).toEqual({ objetivo: 'Ganar masa' });

    // Archivar el campo lo saca de la validación.
    await owner.patch(`/custom-fields/${def.body.id}`, { archived: true });
    expect((await owner.post('/clients', { firstName: 'Sin', lastName: 'Objetivo' })).status).toBe(201);
    const fields = await owner.get('/custom-fields?entity=client');
    expect(fields.body.map((f: { key: string }) => f.key)).toEqual(['horas_sueno']);
  });

  it('invita al cliente a su portal y entra con su perfil de cliente', async () => {
    const email = `${slug}-portal@prueba.test`;
    const c = await owner.post('/clients', { firstName: 'Carlos', lastName: 'Portal', email });
    const sinCorreo = await owner.post('/clients', { firstName: 'Sin', lastName: 'Correo' });
    expect((await owner.post(`/clients/${sinCorreo.body.id}/portal-invitation`)).status).toBe(400);
    expect((await nutri.post(`/clients/${c.body.id}/portal-invitation`)).status).toBe(404);
    expect((await owner.post(`/clients/${c.body.id}/portal-invitation`)).status).toBe(204);

    const guest = browser(app, slug);
    const token = tokenFromMail(lastMailTo(app, email).text);
    expect((await guest.get(`/auth/invitation?token=${encodeURIComponent(token)}`)).body).toMatchObject({ kind: 'client', firstName: 'Carlos' });
    const acc = await guest.post('/auth/accept-invitation', { token, password: PASSWORD });
    expect(acc.body.session).toMatchObject({ kind: 'client', client: { id: c.body.id } });
    // El cliente no entra a las rutas del equipo.
    expect((await guest.get('/clients')).status).toBe(403);
    const detail = await owner.get(`/clients/${c.body.id}`);
    expect(detail.body.hasPortalAccess).toBe(true);
    // Con acceso al portal, el correo ya no se cambia desde el expediente.
    expect((await owner.patch(`/clients/${c.body.id}`, { email: `${slug}-otro@prueba.test` })).status).toBe(409);
    expect((await owner.post(`/clients/${c.body.id}/portal-invitation`)).status).toBe(409);
  });

  it('otra organización no ve estos clientes', async () => {
    const otherSlug = uniq('ajena');
    const email = `${otherSlug}@prueba.test`;
    expect((await signup(app, otherSlug, email)).status).toBe(201);
    const stranger = await login(app, otherSlug, email);
    const mine = (await owner.get('/clients')).body.items[0];
    expect((await stranger.get(`/clients/${mine.id}`)).status).toBe(404);
    expect((await stranger.get('/clients')).body.items).toHaveLength(0);
    expect((await stranger.patch(`/clients/${mine.id}`, { phone: '1' })).status).toBe(404);
    expect((await stranger.post(`/clients/${mine.id}/portal-invitation`)).status).toBe(404);
  });
});

describe('Marca de la organización', () => {
  let app: INestApplication;
  let slug: string;
  let owner: Browser;

  beforeAll(async () => {
    app = await createTestApp();
    slug = uniq('marca');
    const email = `${slug}@prueba.test`;
    expect((await signup(app, slug, email)).status).toBe(201);
    owner = await login(app, slug, email);
  });
  afterAll(async () => {
    await app?.close();
  });

  it('guarda el nombre visible y lo muestra en la pantalla pública; los colores ya no se guardan (D137)', async () => {
    const res = await owner.put('/branding', { displayName: 'Vida Sana', primaryColor: '#123456', fontFamily: 'Inter' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ displayName: 'Vida Sana', logoUrl: null });
    const pub = await browser(app, slug).get('/public/organization');
    expect(pub.body.branding).toEqual({ displayName: 'Vida Sana', logoUrl: null });
  });

  it('sube el logo, lo sirve en la pantalla pública y rechaza lo que no es imagen', async () => {
    const svg = await owner.putRaw('/branding/logo', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'image/png');
    expect(svg.status).toBe(400);
    const up = await owner.putRaw('/branding/logo', PNG, 'image/png');
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    expect(up.body.logoUrl).toMatch(/^\/api\/public\/organization\/logo\?v=/);

    const pub = await browser(app, slug).get('/public/organization');
    expect(pub.body.branding.logoUrl).toBe(up.body.logoUrl);
    const img = await browser(app, slug).get('/public/organization/logo');
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(img.body as Buffer, PNG)).toBe(0);

    const del = await owner.delete('/branding/logo');
    expect(del.body.logoUrl).toBeNull();
    expect((await browser(app, slug).get('/public/organization/logo')).status).toBe(404);
  });

  it('solo quien configura la organización cambia la marca', async () => {
    const email = `${slug}-nutri@prueba.test`;
    const { b } = await inviteAndAccept(app, owner, slug, 'nutritionist', email);
    expect((await b.get('/branding')).status).toBe(200);
    expect((await b.put('/branding', { displayName: 'Otra' })).status).toBe(403);
    expect((await b.putRaw('/branding/logo', PNG, 'image/png')).status).toBe(403);
  });
});
