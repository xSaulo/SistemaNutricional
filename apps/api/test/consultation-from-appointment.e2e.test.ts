import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization } from './helpers';

/** Hora redonda en UTC, minutos desde ahora. */
const minutesFromNow = (m: number) => new Date(Math.floor((Date.now() + m * 60_000) / 60_000) * 60_000).toISOString();

describe('Consulta desde la cita (D157)', () => {
  let app: INestApplication;
  let owner: Browser;
  let nutri: Browser;
  let nutriId: string;
  let trainer: Browser;
  let clientId: string;
  let inProgress: string;
  let later: string;

  beforeAll(async () => {
    app = await createTestApp();
    const slug = uniq('consulta-cita');
    owner = await newOrganization(app, slug);
    const n = await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`);
    nutri = n.b;
    nutriId = n.membershipId;
    trainer = (await inviteAndAccept(app, owner, slug, 'trainer', `entre-${slug}@prueba.test`)).b;
    const c = await nutri.post('/clients', { firstName: 'Lía', lastName: 'Consulta', status: 'prospect' });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    clientId = c.body.id;
    const a = await nutri.post('/appointments', { clientId, membershipId: nutriId, startsAt: minutesFromNow(-10), durationMin: 60 });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    inProgress = a.body.id;
    const b = await nutri.post('/appointments', { clientId, membershipId: nutriId, startsAt: minutesFromNow(60 * 24 * 3), durationMin: 60 });
    expect(b.status, JSON.stringify(b.body)).toBe(201);
    later = b.body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('la cita en curso sigue en próximas hasta que termina', async () => {
    const page = await nutri.get(`/clients/${clientId}/appointments`);
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    expect(page.body.upcoming.map((x: { id: string }) => x.id)).toEqual([inProgress, later]);
    expect(page.body.past).toEqual([]);
  });

  it('iniciarla desde la cita la deja atendida y lleva a la persona que atiende', async () => {
    const res = await owner.post(`/clients/${clientId}/consultations`, {
      consultationType: 'initial',
      occurredAt: minutesFromNow(-10),
      durationMin: 60,
      appointmentId: inProgress,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ appointmentId: inProgress, membershipId: nutriId, closedAt: null });

    const page = await nutri.get(`/clients/${clientId}/appointments`);
    expect(page.body.past.map((x: { id: string; status: string }) => [x.id, x.status])).toEqual([[inProgress, 'completed']]);
    const client = await nutri.get(`/clients/${clientId}`);
    expect(client.body.status).toBe('active');

    const again = await nutri.post(`/clients/${clientId}/consultations`, { occurredAt: minutesFromNow(0), appointmentId: inProgress });
    expect(again.status).toBe(409);

    const links = await nutri.get(`/consultations/by-appointment?appointmentIds=${inProgress},${later}`);
    expect(links.status, JSON.stringify(links.body)).toBe(200);
    expect(links.body).toEqual([{ appointmentId: inProgress, consultationId: res.body.id, clientId, closedAt: null }]);
  });

  it('con la cita de hoy atendida, la siguiente cuenta como «Próxima cita» en el arranque', async () => {
    const res = await nutri.get(`/clients/${clientId}/onboarding`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.steps.find((s: { key: string }) => s.key === 'appointment')).toMatchObject({ state: 'done' });
  });

  it('solo quien maneja esa agenda la inicia', async () => {
    const res = await trainer.post(`/clients/${clientId}/consultations`, { occurredAt: minutesFromNow(0), appointmentId: later });
    expect([403, 404]).toContain(res.status);
    const other = await newOrganization(app, uniq('consulta-otra'));
    expect((await other.get(`/consultations/by-appointment?appointmentIds=${inProgress}`)).body).toEqual([]);
  });

  it('el registro cuenta lo hecho y la bitácora dice quién y cuándo', async () => {
    const list = await nutri.get(`/clients/${clientId}/consultations`);
    const id = list.body.items[0].id as string;
    const m = await nutri.post(`/clients/${clientId}/measurements`, { measuredAt: minutesFromNow(0), values: { weight: 70, height: 165 } });
    expect(m.status, JSON.stringify(m.body)).toBe(201);
    expect((await nutri.patch(`/clients/${clientId}/consultations/${id}`, { notes: 'Primera consulta.' })).status).toBe(200);
    expect((await nutri.post(`/clients/${clientId}/consultations/${id}/close`)).status).toBe(201);

    const rec = await nutri.get(`/clients/${clientId}/consultations/${id}/record`);
    expect(rec.status, JSON.stringify(rec.body)).toBe(200);
    expect(rec.body.open).toBe(false);
    const labels = rec.body.log.map((l: { label: string }) => l.label);
    expect(labels).toContain('Marcó la cita como atendida');
    expect(labels).toContain('Inició la consulta');
    expect(labels).toContain('Pasó a cliente activo');
    expect(labels).toContain('Anotó en la consulta');
    expect(labels.at(-1)).toBe('Finalizó la consulta');
    expect(rec.body.log.find((l: { label: string }) => l.label === 'Inició la consulta').actorName).toMatch(/\S/);
    expect(rec.body.summary.measurements).toBe(1);
    expect(labels).toContain('Registró mediciones');

    // Lo que pasa después de finalizarla no entra.
    await nutri.post('/appointments', { clientId, membershipId: nutriId, startsAt: minutesFromNow(60 * 24 * 7), durationMin: 30 });
    const again = await nutri.get(`/clients/${clientId}/consultations/${id}/record`);
    expect(again.body.log).toEqual(rec.body.log);

    // La siguiente, anotada con una hora de antes, no se trae la bitácora de la anterior.
    const next = await nutri.post(`/clients/${clientId}/consultations`, { occurredAt: minutesFromNow(-60) });
    expect(next.status, JSON.stringify(next.body)).toBe(201);
    const nextRec = await nutri.get(`/clients/${clientId}/consultations/${next.body.id}/record`);
    expect(nextRec.body.open).toBe(true);
    expect(nextRec.body.log.map((l: { label: string }) => l.label)).toEqual(['Agendó una cita', 'Inició la consulta']);
  });
});
