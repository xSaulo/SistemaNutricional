import type { INestApplication } from '@nestjs/common';
import { parseGuide } from '@sn/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { browser, createTestApp, lastMailTo, tokenFromMail, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization, PASSWORD } from './helpers';

type Summary = { id: string; title: string; isPlatform: boolean; isPublished: boolean; basedOnId: string | null; replacedById: string | null };

const WEIGH = '0193f2a0-0000-7000-8000-0000000d0001';
const CUPS = '0193f2a0-0000-7000-8000-0000000d0002';

describe('Guías para el cliente', () => {
  let app: INestApplication;
  let slug: string;
  let owner: Browser;
  let assistant: Browser;
  let portal: Browser;
  let other: Browser;
  let ownId: string;
  let copyId: string;

  beforeAll(async () => {
    app = await createTestApp();
    slug = uniq('guias');
    owner = await newOrganization(app, slug);
    assistant = (await inviteAndAccept(app, owner, slug, 'assistant', `asist-${slug}@prueba.test`)).b;
    other = await newOrganization(app, uniq('guias-otra'));
    const email = `${uniq('cli')}@prueba.test`;
    const c = await owner.post('/clients', { firstName: 'Ana', lastName: 'Guías', email });
    expect(c.status).toBe(201);
    expect((await owner.post(`/clients/${c.body.id}/portal-invitation`)).status).toBe(204);
    portal = browser(app, slug);
    const token = tokenFromMail(lastMailTo(app, email).text);
    expect((await portal.post('/auth/accept-invitation', { token, password: PASSWORD })).status).toBe(200);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('trae las guías de la plataforma, todas con el formato correcto', async () => {
    const list = await portal.get('/portal/learning-resources');
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    const titles = (list.body as Summary[]).map((g) => g.title);
    expect(titles.slice(0, 3)).toEqual(['Cómo pesar tus alimentos', 'Tazas y cucharas medidoras', 'Porciones con la mano']);
    for (const g of list.body as Summary[]) {
      const full = await portal.get(`/portal/learning-resources/${g.id}`);
      expect(full.status).toBe(200);
      expect(parseGuide(full.body.bodyMd).problems, g.title).toEqual([]);
    }
  });

  it('cualquiera del equipo las lee; escribir pide permiso', async () => {
    expect((await assistant.get('/learning-resources')).status).toBe(200);
    expect((await assistant.post('/learning-resources', { category: 'general', title: 'X', bodyMd: 'Hola' })).status).toBe(403);
    expect((await portal.get('/learning-resources')).status).toBe(403);
  });

  it('las de la plataforma no se editan ni se borran', async () => {
    const body = { category: 'food_weighing', title: 'Cambio', bodyMd: 'Texto' };
    expect((await owner.put(`/learning-resources/${WEIGH}`, body)).status).toBe(403);
    expect((await owner.delete(`/learning-resources/${WEIGH}`)).status).toBe(403);
  });

  it('una guía propia se ve en el portal solo publicada', async () => {
    const bad = await owner.post('/learning-resources', { category: 'general', title: 'Mal', bodyMd: '![x](ilustracion:dragon)' });
    expect(bad.status).toBe(400);

    const res = await owner.post('/learning-resources', {
      category: 'general',
      title: 'Nuestra guía',
      bodyMd: '## Hola\n- **uno**\n![Vaso](ilustracion:vaso)',
      sortOrder: 5,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    ownId = res.body.id;
    expect(res.body).toMatchObject({ isPlatform: false, isPublished: false });
    expect((await portal.get(`/portal/learning-resources/${ownId}`)).status).toBe(404);

    const pub = await owner.put(`/learning-resources/${ownId}`, { category: 'general', title: 'Nuestra guía', bodyMd: 'Listo', isPublished: true, sortOrder: 5 });
    expect(pub.status).toBe(200);
    const list = (await portal.get('/portal/learning-resources')).body as Summary[];
    expect(list[0]!.id).toBe(ownId);
    expect((await portal.get(`/portal/learning-resources/${ownId}`)).body.bodyMd).toBe('Listo');
  });

  it('otra organización no ve las guías propias', async () => {
    expect((await other.get(`/learning-resources/${ownId}`)).status).toBe(404);
    expect(((await other.get('/learning-resources')).body as Summary[]).some((g) => g.id === ownId)).toBe(false);
    expect((await other.put(`/learning-resources/${ownId}`, { category: 'general', title: 'X', bodyMd: 'Y' })).status).toBe(404);
  });

  it('la copia reemplaza a la de la plataforma en el portal, aunque esté sin publicar', async () => {
    const copy = await owner.post(`/learning-resources/${CUPS}/copy`);
    expect(copy.status, JSON.stringify(copy.body)).toBe(201);
    copyId = copy.body.id;
    expect(copy.body).toMatchObject({ title: 'Tazas y cucharas medidoras', basedOnId: CUPS, isPublished: false, isPlatform: false });
    expect((await owner.post(`/learning-resources/${CUPS}/copy`)).status).toBe(409);

    const team = (await owner.get('/learning-resources')).body as Summary[];
    expect(team.find((g) => g.id === CUPS)?.replacedById).toBe(copyId);
    // Sin publicar: ni la original ni la copia.
    let ids = ((await portal.get('/portal/learning-resources')).body as Summary[]).map((g) => g.id);
    expect(ids).not.toContain(CUPS);
    expect(ids).not.toContain(copyId);
    expect((await portal.get(`/portal/learning-resources/${CUPS}`)).status).toBe(404);

    const full = (await owner.get(`/learning-resources/${copyId}`)).body;
    await owner.put(`/learning-resources/${copyId}`, { ...full, bodyMd: `${full.bodyMd}\n\n> En el consultorio te prestamos tazas.`, isPublished: true });
    ids = ((await portal.get('/portal/learning-resources')).body as Summary[]).map((g) => g.id);
    expect(ids).toContain(copyId);
    expect(ids).not.toContain(CUPS);

    // Al borrar la copia vuelve la de la plataforma.
    expect((await owner.delete(`/learning-resources/${copyId}`)).status).toBe(204);
    ids = ((await portal.get('/portal/learning-resources')).body as Summary[]).map((g) => g.id);
    expect(ids).toContain(CUPS);
  });
});
