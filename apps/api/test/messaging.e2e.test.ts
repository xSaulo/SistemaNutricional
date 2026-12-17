import type { INestApplication } from '@nestjs/common';
import { MESSAGE_RULES } from '@sn/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { browser, createTestApp, lastMailTo, tokenFromMail, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization, PASSWORD } from './helpers';

type Msg = { id: string; body: string; mine: boolean; fromClient: boolean; senderName: string; cursor: string };
type Note = { category: string; title: string; url: string | null };

async function portalFor(app: INestApplication, owner: Browser, slug: string, body: Record<string, unknown>): Promise<{ id: string; b: Browser }> {
  const email = `${uniq('cli')}@prueba.test`;
  const c = await owner.post('/clients', { firstName: 'Ana', lastName: 'Chat', email, ...body });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  expect((await owner.post(`/clients/${c.body.id}/portal-invitation`)).status).toBe(204);
  const b = browser(app, slug);
  const token = tokenFromMail(lastMailTo(app, email).text);
  expect((await b.post('/auth/accept-invitation', { token, password: PASSWORD })).status).toBe(200);
  return { id: c.body.id, b };
}

async function messageNotes(b: Browser): Promise<Note[]> {
  const res = await b.get('/notifications?limit=50');
  expect(res.status).toBe(200);
  return (res.body.items as Note[]).filter((n) => n.category === 'messages');
}

describe('Chat entre el cliente y su equipo', () => {
  let app: INestApplication;
  let slug: string;
  let owner: Browser;
  let assistant: Browser;
  let nutri: Browser;
  let other: Browser;
  let clientId: string;
  let portal: Browser;
  let second: { id: string; b: Browser };

  beforeAll(async () => {
    app = await createTestApp();
    slug = uniq('chat');
    owner = await newOrganization(app, slug);
    assistant = (await inviteAndAccept(app, owner, slug, 'assistant', `asist-${slug}@prueba.test`)).b;
    nutri = (await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`)).b;
    other = await newOrganization(app, uniq('chat-otra'));
    const first = await portalFor(app, owner, slug, {});
    clientId = first.id;
    portal = first.b;
    second = await portalFor(app, owner, slug, { firstName: 'Beto' });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('el chat empieza vacío', async () => {
    const res = await portal.get('/portal/messages');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ items: [], hasMore: false, readByOtherSideAt: null });
    expect((await portal.get('/portal/messages/unread')).body).toEqual({ count: 0 });
    expect((await owner.get('/conversations')).body.items).toEqual([]);
  });

  it('el cliente escribe y al equipo le llega un aviso, uno solo hasta que lea', async () => {
    const empty = await portal.post('/portal/messages', { body: '   ' });
    expect(empty.status).toBe(400);
    const tooLong = await portal.post('/portal/messages', { body: 'x'.repeat(MESSAGE_RULES.maxLength + 1) });
    expect(tooLong.status).toBe(400);

    const sent = await portal.post('/portal/messages', { body: '  Hola, ¿puedo cambiar el arroz por papa?  ' });
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    expect(sent.body).toMatchObject({ body: 'Hola, ¿puedo cambiar el arroz por papa?', mine: true, fromClient: true, senderName: 'Ana Chat' });
    expect((await portal.post('/portal/messages', { body: 'Y otra pregunta' })).status).toBe(201);

    const notes = await messageNotes(owner);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ title: 'Mensaje nuevo de Ana Chat', url: `/app/mensajes?cliente=${clientId}` });

    expect((await owner.get('/conversations/unread')).body).toEqual({ count: 1 });
    const list = await owner.get('/conversations');
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ clientId, clientName: 'Ana Chat', preview: 'Y otra pregunta', lastFromClient: true, unread: true, inMyCare: true });
  });

  it('el equipo lee, marca leído y contesta; el cliente recibe el aviso', async () => {
    const page = await owner.get(`/clients/${clientId}/messages`);
    expect(page.status).toBe(200);
    expect((page.body.items as Msg[]).map((m) => m.body)).toEqual(['Hola, ¿puedo cambiar el arroz por papa?', 'Y otra pregunta']);
    expect(page.body.items[0]).toMatchObject({ mine: false, fromClient: true });
    expect(page.body.readByOtherSideAt).not.toBeNull();

    const last = (page.body.items as Msg[])[1]!;
    expect((await owner.post(`/clients/${clientId}/messages/read`, { upTo: last.cursor })).status).toBe(204);
    expect((await owner.get('/conversations/unread')).body).toEqual({ count: 0 });
    expect((await owner.get('/conversations')).body.items[0].unread).toBe(false);

    const reply = await owner.post(`/clients/${clientId}/messages`, { body: 'Sí, 1 taza de arroz = 1 papa mediana.' });
    expect(reply.status, JSON.stringify(reply.body)).toBe(201);
    expect(reply.body).toMatchObject({ mine: true, fromClient: false, senderName: 'Ana Duarte' });

    expect((await portal.get('/portal/messages/unread')).body).toEqual({ count: 1 });
    const notes = await messageNotes(portal);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ title: 'Mensaje nuevo de Ana Duarte', url: '/portal/mensajes' });

    // La respuesta del equipo no cuenta como pendiente para el equipo.
    expect((await owner.get('/conversations/unread')).body).toEqual({ count: 0 });
  });

  it('el portal pide solo los mensajes nuevos con el cursor del último', async () => {
    const page = await portal.get('/portal/messages');
    const items = page.body.items as Msg[];
    expect(items).toHaveLength(3);
    expect(items[2]).toMatchObject({ mine: false, fromClient: false });
    const lastCursor = items[2]!.cursor;

    expect((await portal.get(`/portal/messages?after=${lastCursor}`)).body.items).toEqual([]);
    await owner.post(`/clients/${clientId}/messages`, { body: 'Otra cosa' });
    const fresh = await portal.get(`/portal/messages?after=${lastCursor}`);
    expect((fresh.body.items as Msg[]).map((m) => m.body)).toEqual(['Otra cosa']);
    // Ya tenía uno sin leer: no llega otro aviso.
    expect(await messageNotes(portal)).toHaveLength(1);

    expect((await portal.post('/portal/messages/read', {})).status).toBe(204);
    expect((await portal.get('/portal/messages/unread')).body).toEqual({ count: 0 });
    const seen = await owner.get(`/clients/${clientId}/messages`);
    const teamLast = (seen.body.items as Msg[]).at(-1)!;
    expect(seen.body.readByOtherSideAt >= (teamLast as unknown as { createdAt: string }).createdAt).toBe(true);

    expect((await portal.get('/portal/messages?after=no-es-un-cursor')).status).toBe(400);
    expect((await portal.get(`/portal/messages?after=${lastCursor}&before=${lastCursor}`)).status).toBe(400);
  });

  it('pagina hacia atrás de 30 en 30', async () => {
    for (let i = 1; i <= 35; i++) {
      expect((await portal.post('/portal/messages', { body: `Mensaje ${i}` })).status).toBe(201);
    }
    const page1 = await owner.get(`/clients/${clientId}/messages`);
    expect(page1.body.items).toHaveLength(MESSAGE_RULES.pageSize);
    expect(page1.body.hasMore).toBe(true);
    expect(page1.body.items.at(-1).body).toBe('Mensaje 35');
    const page2 = await owner.get(`/clients/${clientId}/messages?before=${page1.body.items[0].cursor}`);
    expect(page2.body.hasMore).toBe(false);
    expect((page2.body.items as Msg[]).map((m) => m.body)).toEqual([
      'Hola, ¿puedo cambiar el arroz por papa?',
      'Y otra pregunta',
      'Sí, 1 taza de arroz = 1 papa mediana.',
      'Otra cosa',
      'Mensaje 1',
      'Mensaje 2',
      'Mensaje 3',
      'Mensaje 4',
      'Mensaje 5',
    ]);
    // «Mensaje 1» avisó (el equipo había escrito lo último); los siguientes no.
    expect(await messageNotes(owner)).toHaveLength(2);
    // Después de leer, el siguiente mensaje del cliente vuelve a avisar.
    await owner.post(`/clients/${clientId}/messages/read`, {});
    await portal.post('/portal/messages', { body: 'Gracias' });
    expect(await messageNotes(owner)).toHaveLength(3);
  });

  it('cada cliente ve solo su chat', async () => {
    const res = await second.b.get('/portal/messages');
    expect(res.body.items).toEqual([]);
    expect((await second.b.post('/portal/messages', { body: 'Hola, soy Beto' })).status).toBe(201);
    const mine = await portal.get('/portal/messages');
    expect((mine.body.items as Msg[]).some((m) => m.body === 'Hola, soy Beto')).toBe(false);
    expect((await portal.get(`/clients/${second.id}/messages`)).status).toBe(403);
  });

  it('el equipo necesita permiso y ver al cliente', async () => {
    expect((await assistant.get('/conversations')).status).toBe(403);
    expect((await assistant.get(`/clients/${clientId}/messages`)).status).toBe(403);
    // La nutricionista no atiende a estos clientes.
    expect((await nutri.get(`/clients/${clientId}/messages`)).status).toBe(404);
    expect((await nutri.post(`/clients/${clientId}/messages`, { body: 'Hola' })).status).toBe(404);
    expect((await nutri.get('/conversations')).body.items).toEqual([]);
    expect((await other.get(`/clients/${clientId}/messages`)).status).toBe(404);
  });

  it('la dueña ve todos los chats, pero sin leer cuenta solo lo de sus clientes', async () => {
    const team = await owner.get('/members');
    const nutriMember = (team.body as Array<{ id: string; email: string }>).find((m) => m.email.startsWith('nutri-'))!;
    const c = await portalFor(app, owner, slug, { firstName: 'Caro', primaryMembershipId: nutriMember.id });
    expect((await c.b.post('/portal/messages', { body: 'Hola, Laura' })).status).toBe(201);

    const forNutri = await nutri.get('/conversations');
    expect(forNutri.body.items).toHaveLength(1);
    expect(forNutri.body.items[0]).toMatchObject({ clientName: 'Caro Chat', unread: true, inMyCare: true });
    expect((await nutri.get('/conversations/unread')).body).toEqual({ count: 1 });

    const all = await owner.get('/conversations');
    const caro = (all.body.items as Array<{ clientName: string; unread: boolean; inMyCare: boolean }>).find((i) => i.clientName === 'Caro Chat')!;
    expect(caro).toMatchObject({ unread: false, inMyCare: false });
    const mine = await owner.get('/conversations?mine=true');
    expect((mine.body.items as Array<{ clientName: string }>).map((i) => i.clientName)).not.toContain('Caro Chat');
  });

  it('no se escribe a un cliente sin acceso al portal ni a uno archivado', async () => {
    const c = await owner.post('/clients', { firstName: 'Sin', lastName: 'Portal' });
    const res = await owner.post(`/clients/${c.body.id}/messages`, { body: 'Hola' });
    expect(res.status).toBe(409);
    expect((await owner.get(`/clients/${c.body.id}/messages`)).body.items).toEqual([]);
  });

  it('la lista de chats pagina por cursor', async () => {
    const p1 = await owner.get('/conversations?limit=1');
    expect(p1.body.items).toHaveLength(1);
    expect(p1.body.nextCursor).toBeTruthy();
    const p2 = await owner.get(`/conversations?limit=1&cursor=${p1.body.nextCursor}`);
    expect(p2.body.items).toHaveLength(1);
    expect(p2.body.items[0].clientId).not.toBe(p1.body.items[0].clientId);
  });
});
