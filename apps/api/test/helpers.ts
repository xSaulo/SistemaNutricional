import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { expect } from 'vitest';
import { provisionOrganization } from '../src/database/scripts/fixtures';
import { PasswordService } from '../src/modules/auth/password.service';
import { UsersService } from '../src/modules/auth/users.service';
import { browser, db, lastMailTo, tokenFromMail } from './app';

export const PASSWORD = 'Prueba12345';
export type Browser = ReturnType<typeof browser>;

export async function login(app: INestApplication, slug: string, email: string, password = PASSWORD): Promise<Browser> {
  const b = browser(app, slug);
  const res = await b.post('/auth/login', { email, password });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return b;
}

/**
 * Monta una organización activa como lo haría el proveedor (ya no hay registro
 * público, D142) y devuelve la sesión de su dueña, `${slug}@prueba.test`.
 */
export async function newOrganization(app: INestApplication, slug: string, email = `${slug}@prueba.test`, password = PASSWORD): Promise<Browser> {
  await provisionOrganization(app, { slug, name: `Clínica ${slug}`, owner: { email, firstName: 'Ana', lastName: 'Duarte', password } });
  return login(app, slug, email, password);
}

/** Crea una cuenta suelta, con contraseña y el correo confirmado o no. */
export async function newAccount(app: INestApplication, email: string, opts: { password?: string; verified?: boolean } = {}): Promise<string> {
  const users = app.get(UsersService);
  const passwordHash = await app.get(PasswordService).hash(opts.password ?? PASSWORD);
  return db(app).asSystem(async () => {
    const id = await users.create({ email, firstName: 'Ana', lastName: 'Duarte', passwordHash });
    if (opts.verified) await users.markEmailVerified(id);
    return id;
  });
}

/** Invita, acepta con contraseña y devuelve la sesión de la persona invitada. */
export async function inviteAndAccept(
  app: INestApplication,
  owner: Browser,
  slug: string,
  roleKey: string,
  email: string,
): Promise<{ b: Browser; membershipId: string }> {
  const roles = await owner.get('/roles');
  const role = roles.body.find((r: { key: string }) => r.key === roleKey);
  const inv = await owner.post('/members/invitations', { email, firstName: 'Laura', lastName: 'Mora', roleId: role.id, specialtyCode: 'nutrition' });
  expect(inv.status, JSON.stringify(inv.body)).toBe(201);
  const b = browser(app, slug);
  const acc = await b.post('/auth/accept-invitation', { token: tokenFromMail(lastMailTo(app, email).text), password: PASSWORD });
  expect(acc.status, JSON.stringify(acc.body)).toBe(200);
  return { b, membershipId: inv.body.membershipId };
}

/** Sube un archivo con POST y cuerpo crudo. */
export function postRaw(b: Browser, path: string, body: Buffer, contentType: string): request.Test {
  return b.agent.post(`/api${path}`).set('Host', b.host).set('Content-Type', contentType).send(body);
}
