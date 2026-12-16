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
    get: (path: string) => agent.get(`/api${path}`).set('Host', host),
    post: (path: string, body?: object) => agent.post(`/api${path}`).set('Host', host).send(body ?? {}),
  };
}

export const outbox = (app: INestApplication) => app.get(MailService).outbox;
export const db = (app: INestApplication) => app.get(DatabaseService);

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
