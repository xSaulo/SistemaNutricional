import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { expect } from 'vitest';
import { browser, lastMailTo, tokenFromMail } from './app';

export const PASSWORD = 'Prueba12345';
export type Browser = ReturnType<typeof browser>;

export function signup(app: INestApplication, slug: string, email: string, password = PASSWORD): request.Test {
  return request(app.getHttpServer())
    .post('/api/public/signup')
    .set('Host', 'localhost')
    .send({ organizationName: `Clínica ${slug}`, slug, firstName: 'Ana', lastName: 'Duarte', email, password });
}

export async function login(app: INestApplication, slug: string, email: string, password = PASSWORD): Promise<Browser> {
  const b = browser(app, slug);
  const res = await b.post('/auth/login', { email, password });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return b;
}

/** Registra una organización nueva y devuelve la sesión de su dueña. */
export async function newOrganization(app: INestApplication, slug: string): Promise<Browser> {
  const email = `${slug}@prueba.test`;
  const res = await signup(app, slug, email);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return login(app, slug, email);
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
