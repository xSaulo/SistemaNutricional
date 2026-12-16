import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { DatabaseService } from '../src/database/database.service';
import { MailService } from '../src/modules/mail/mail.service';

export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: ['error'] });
  configureApp(app);
  await app.init();
  return app;
}

/** Cliente HTTP que guarda las cookies como un navegador en el subdominio dado. */
export function browser(app: INestApplication, slug: string) {
  const agent = request.agent(app.getHttpServer());
  const host = `${slug}.localhost`;
  return {
    agent,
    host,
    get: (path: string) => agent.get(`/api${path}`).set('Host', host),
    post: (path: string, body?: object) => agent.post(`/api${path}`).set('Host', host).send(body ?? {}),
    put: (path: string, body?: object) => agent.put(`/api${path}`).set('Host', host).send(body ?? {}),
    patch: (path: string, body?: object) => agent.patch(`/api${path}`).set('Host', host).send(body ?? {}),
    delete: (path: string) => agent.delete(`/api${path}`).set('Host', host),
    /** Sube un cuerpo crudo (por ejemplo, una imagen). */
    putRaw: (path: string, body: Buffer, contentType: string) => agent.put(`/api${path}`).set('Host', host).set('Content-Type', contentType).send(body),
  };
}

export const outbox = (app: INestApplication) => app.get(MailService).outbox;
export const db = (app: INestApplication) => app.get(DatabaseService);

/** Token de un enlace de correo (…?token=XYZ). */
export function tokenFromMail(text: string): string {
  const m = /token=([A-Za-z0-9_%-]+)/.exec(text);
  if (!m) throw new Error('El correo no trae enlace con token.');
  return decodeURIComponent(m[1]!);
}

/** Último correo enviado a esa dirección. */
export function lastMailTo(app: INestApplication, to: string) {
  const mails = outbox(app).filter((m) => m.to === to);
  const last = mails[mails.length - 1];
  if (!last) throw new Error(`No hay correos para ${to}.`);
  return last;
}

/** Lee las cookies Set-Cookie de una respuesta como { nombre: valor }. */
export function cookiesOf(res: request.Response): Record<string, string> {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const out: Record<string, string> = {};
  for (const c of raw ?? []) {
    const [pair] = c.split(';');
    const [name, ...rest] = pair!.split('=');
    out[name!.trim()] = rest.join('=');
  }
  return out;
}

let seq = 0;
/** Sufijo único por prueba para no chocar con datos de otras pruebas. */
export function uniq(prefix: string): string {
  seq += 1;
  return `${prefix}${Date.now().toString(36)}${seq}`;
}
