import type { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { totpCode, totpStep } from '../src/common/auth/totp';
import { provisionOrganization } from '../src/database/scripts/fixtures';
import { userMfaFactors, users } from '../src/database/schema';
import { browser, createTestApp, db, outbox, uniq } from './app';

const PASSWORD = 'Prueba12345';

describe('Segundo factor', () => {
  let app: INestApplication;
  let slug: string;
  let ids: Awaited<ReturnType<typeof provisionOrganization>>;
  const owner = { email: '', firstName: 'Ana', lastName: 'Duarte', password: PASSWORD };
  const nutri = { email: '', firstName: 'Lucía', lastName: 'Mora', password: PASSWORD };
  const client = { email: '', firstName: 'Carlos', lastName: 'Rojas', password: PASSWORD };
  const secrets = new Map<string, string>();

  /** Código válido ahora; borra el último paso usado para poder repetir pasos dentro de la prueba. */
  const freshCode = async (userId: string) => {
    await db(app).asSystem((tx) => tx.update(userMfaFactors).set({ lastUsedStep: null }).where(eq(userMfaFactors.userId, userId)));
    return totpCode(secrets.get(userId)!, totpStep());
  };

  const loggedIn = async (person: { email: string }) => {
    const b = browser(app, slug);
    const res = await b.post('/auth/login', { email: person.email, password: PASSWORD });
    return { b, res };
  };

  /** Activa el segundo factor desde «Mi cuenta» y devuelve los códigos de recuperación. */
  const enable = async (person: { email: string }, userId: string) => {
    const { b, res } = await loggedIn(person);
    expect(res.status).toBe(200);
    const enroll = await b.post('/account/mfa/enroll');
    expect(enroll.status).toBe(200);
    expect(enroll.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    secrets.set(userId, enroll.body.secret);
    const confirm = await b.post('/account/mfa/confirm', { code: await freshCode(userId) });
    expect(confirm.status).toBe(200);
    return confirm.body.recoveryCodes as string[];
  };

  const resetLock = (userId: string) =>
    db(app).asSystem((tx) => tx.update(users).set({ failedLoginCount: 0, lockedUntil: null }).where(eq(users.id, userId)));

  beforeAll(async () => {
    app = await createTestApp();
    slug = uniq('mfa');
    owner.email = `${slug}-duena@prueba.test`;
    nutri.email = `${slug}-nutri@prueba.test`;
    client.email = `${slug}-cliente@prueba.test`;
    ids = await provisionOrganization(app, { slug, name: 'Clínica Segura', owner, nutritionist: nutri, client });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('se activa desde la cuenta y después pide el código al ingresar', async () => {
    const { b } = await loggedIn(owner);
    const before = await b.get('/account/mfa');
    expect(before.body).toMatchObject({ enabled: false, required: false, recoveryCodesLeft: 0 });

    const wrong = await b.post('/account/mfa/enroll');
    secrets.set(ids.ownerId, wrong.body.secret);
    const bad = await b.post('/account/mfa/confirm', { code: '000000' });
    expect(bad.status).toBe(400);

    const codes = await enable(owner, ids.ownerId);
    expect(codes).toHaveLength(10);
    expect(codes[0]).toMatch(/^[a-z0-9]{5}-[a-z0-9]{5}$/);
    expect(outbox(app).some((m) => m.to === owner.email && /segundo factor/i.test(m.subject))).toBe(true);

    const login = await browser(app, slug).post('/auth/login', { email: owner.email, password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body).toEqual({ mfa: 'verify', challenge: expect.any(String) });
    expect(login.headers['set-cookie']).toBeUndefined();

    const b2 = browser(app, slug);
    const ok = await b2.post('/auth/mfa/verify', { challenge: login.body.challenge, code: await freshCode(ids.ownerId) });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ kind: 'member' });
    expect((await b2.get('/auth/me')).status).toBe(200);
    const status = await b2.get('/account/mfa');
    expect(status.body).toMatchObject({ enabled: true, recoveryCodesLeft: 10 });

    // El reto ya se usó.
    const again = await browser(app, slug).post('/auth/mfa/verify', { challenge: login.body.challenge, code: '123456' });
    expect(again.status).toBe(400);
  });

  it('no acepta el mismo código dos veces ni un código equivocado', async () => {
    const code = await freshCode(ids.ownerId);
    const first = await browser(app, slug).post('/auth/login', { email: owner.email, password: PASSWORD });
    expect((await browser(app, slug).post('/auth/mfa/verify', { challenge: first.body.challenge, code })).status).toBe(200);

    const second = await browser(app, slug).post('/auth/login', { email: owner.email, password: PASSWORD });
    const reused = await browser(app, slug).post('/auth/mfa/verify', { challenge: second.body.challenge, code });
    expect(reused.status).toBe(401);
    expect(reused.body.error.fields.code).toBeTruthy();
    await resetLock(ids.ownerId);
  });

  it('bloquea la cuenta después de varios códigos equivocados', async () => {
    let last: { status: number; body: any } | null = null;
    for (let i = 0; i < 5; i++) {
      const login = await browser(app, slug).post('/auth/login', { email: owner.email, password: PASSWORD });
      if (login.body.challenge) {
        last = await browser(app, slug).post('/auth/mfa/verify', { challenge: login.body.challenge, code: '111111' });
      } else {
        last = login;
      }
    }
    const locked = await browser(app, slug).post('/auth/login', { email: owner.email, password: PASSWORD });
    expect(locked.status).not.toBe(200);
    expect(last).not.toBeNull();
    await resetLock(ids.ownerId);
  });

  it('acepta cada código de recuperación una sola vez y avisa por correo', async () => {
    const { b } = await loggedIn(nutri);
    void b;
    const codes = await enable(nutri, ids.nutritionistId!);
    const login = await browser(app, slug).post('/auth/login', { email: nutri.email, password: PASSWORD });
    const sent = outbox(app).length;
    const ok = await browser(app, slug).post('/auth/mfa/verify', { challenge: login.body.challenge, code: codes[0]!.toUpperCase() });
    expect(ok.status).toBe(200);
    expect(outbox(app).length).toBeGreaterThan(sent);

    const login2 = await browser(app, slug).post('/auth/login', { email: nutri.email, password: PASSWORD });
    const used = await browser(app, slug).post('/auth/mfa/verify', { challenge: login2.body.challenge, code: codes[0] });
    expect(used.status).toBe(401);
    await resetLock(ids.nutritionistId!);
  });

  it('pide códigos nuevos y desactiva con la contraseña y un código', async () => {
    const login = await browser(app, slug).post('/auth/login', { email: nutri.email, password: PASSWORD });
    const b = browser(app, slug);
    await b.post('/auth/mfa/verify', { challenge: login.body.challenge, code: await freshCode(ids.nutritionistId!) });

    const fresh = await b.post('/account/mfa/recovery-codes', { code: await freshCode(ids.nutritionistId!) });
    expect(fresh.status).toBe(200);
    expect(fresh.body.recoveryCodes).toHaveLength(10);
    expect((await b.get('/account/mfa')).body.recoveryCodesLeft).toBe(10);

    const badPassword = await b.post('/account/mfa/disable', { password: 'Otra12345678', code: await freshCode(ids.nutritionistId!) });
    expect(badPassword.status).toBe(400);
    expect(badPassword.body.error.fields.password).toBeTruthy();
    await resetLock(ids.nutritionistId!);

    const off = await b.post('/account/mfa/disable', { password: PASSWORD, code: await freshCode(ids.nutritionistId!) });
    expect(off.status).toBe(204);
    const plain = await browser(app, slug).post('/auth/login', { email: nutri.email, password: PASSWORD });
    expect(plain.body).toMatchObject({ kind: 'member' });
  });

  it('cuando la organización lo exige, el equipo lo configura al ingresar y el cliente no', async () => {
    const { b: ownerB, res } = await (async () => {
      const login = await browser(app, slug).post('/auth/login', { email: owner.email, password: PASSWORD });
      const b = browser(app, slug);
      const r = await b.post('/auth/mfa/verify', { challenge: login.body.challenge, code: await freshCode(ids.ownerId) });
      return { b, res: r };
    })();
    expect(res.status).toBe(200);

    // La nutricionista tiene una sesión abierta sin segundo factor.
    const nutriB = browser(app, slug);
    expect((await nutriB.post('/auth/login', { email: nutri.email, password: PASSWORD })).status).toBe(200);

    const before = await ownerB.get('/organization/security');
    expect(before.body).toEqual({ requireMemberMfa: false, membersWithoutMfa: 1 });
    const on = await ownerB.put('/organization/security', { requireMemberMfa: true });
    expect(on.status).toBe(200);
    expect(on.body.requireMemberMfa).toBe(true);

    // Sin permiso de la organización no se cambia.
    expect((await nutriB.put('/organization/security', { requireMemberMfa: false })).status).toBe(403);
    // La sesión que ya estaba se cierra al renovar.
    expect((await nutriB.post('/auth/refresh')).status).toBe(401);

    const login = await browser(app, slug).post('/auth/login', { email: nutri.email, password: PASSWORD });
    expect(login.body.mfa).toBe('setup');
    const setupB = browser(app, slug);
    const setup = await setupB.post('/auth/mfa/setup', { challenge: login.body.challenge });
    expect(setup.status).toBe(200);
    secrets.set(ids.nutritionistId!, setup.body.secret);
    const confirm = await setupB.post('/auth/mfa/setup/confirm', {
      challenge: login.body.challenge,
      code: totpCode(setup.body.secret, totpStep()),
    });
    expect(confirm.status).toBe(200);
    expect(confirm.body.recoveryCodes).toHaveLength(10);
    expect(confirm.body.session).toMatchObject({ kind: 'member' });
    const st = await setupB.get('/account/mfa');
    expect(st.body).toMatchObject({ enabled: true, required: true });
    const cannot = await setupB.post('/account/mfa/disable', { password: PASSWORD, code: await freshCode(ids.nutritionistId!) });
    expect(cannot.status).toBe(409);

    // El cliente del portal entra sin segundo factor.
    const c = await browser(app, slug).post('/auth/login', { email: client.email, password: PASSWORD });
    expect(c.body).toMatchObject({ kind: 'client' });
    expect((await ownerB.get('/organization/security')).body.membersWithoutMfa).toBe(0);
    await ownerB.put('/organization/security', { requireMemberMfa: false });
  });
});
