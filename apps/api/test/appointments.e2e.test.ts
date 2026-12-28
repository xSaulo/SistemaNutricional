import type { INestApplication } from '@nestjs/common';
import { addDaysIso, dateInZone, weekdayMondayZero } from '@sn/shared';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppointmentsService } from '../src/modules/appointments/appointments.service';
import { browser, createTestApp, lastMailTo, tokenFromMail, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization, PASSWORD } from './helpers';
import { ownerUrl, TEST_DB } from './test-env';

const TZ = 'America/Costa_Rica'; // UTC-6
const today = dateInZone(TZ);
/** El primer lunes que está al menos a 2 días (para que la anticipación mínima no estorbe). */
const monday = (() => {
  let d = addDaysIso(today, 2);
  while (weekdayMondayZero(d) !== 0) d = addDaysIso(d, 1);
  return d;
})();
/** Hora local de Costa Rica de ese lunes, en UTC. */
const at = (hhmm: string, date = monday) => new Date(`${date}T${hhmm}:00-06:00`).toISOString();

type Notice = { title: string; body: string | null; url: string | null; category: string };

async function portalFor(app: INestApplication, inviter: Browser, slug: string, firstName: string): Promise<{ id: string; portal: Browser }> {
  const email = `${uniq('cli')}@prueba.test`;
  const c = await inviter.post('/clients', { firstName, lastName: 'Citas', email });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  expect((await inviter.post(`/clients/${c.body.id}/portal-invitation`)).status).toBe(204);
  const portal = browser(app, slug);
  const token = tokenFromMail(lastMailTo(app, email).text);
  expect((await portal.post('/auth/accept-invitation', { token, password: PASSWORD })).status).toBe(200);
  return { id: c.body.id, portal };
}

describe('Citas', () => {
  let app: INestApplication;
  let pg: Client;
  let slug: string;
  let owner: Browser;
  let nutri: Browser;
  let nutriId: string;
  let assistant: Browser;
  let other: Browser;
  let ana: { id: string; portal: Browser };
  let beto: { id: string; portal: Browser };
  let serviceId: string;
  let anaAppointment: string;
  let betoAppointment: string;
  let appointments: AppointmentsService;

  const inbox = async (b: Browser): Promise<Notice[]> => {
    const res = await b.get('/notifications');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.items;
  };

  beforeAll(async () => {
    app = await createTestApp();
    appointments = app.get(AppointmentsService);
    pg = new Client({ connectionString: ownerUrl(TEST_DB) });
    await pg.connect();
    slug = uniq('citas');
    owner = await newOrganization(app, slug);
    const n = await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`);
    nutri = n.b;
    nutriId = n.membershipId;
    assistant = (await inviteAndAccept(app, owner, slug, 'assistant', `asist-${slug}@prueba.test`)).b;
    other = await newOrganization(app, uniq('citas-otra'));
    ana = await portalFor(app, nutri, slug, 'Ana');
    beto = await portalFor(app, nutri, slug, 'Beto');
  });

  afterAll(async () => {
    await pg?.end();
    await app?.close();
  });

  describe('servicios y horario de atención', () => {
    it('solo quien configura la organización crea servicios', async () => {
      expect((await assistant.post('/services', { name: 'Control' })).status).toBe(403);
      const res = await owner.post('/services', { name: 'Control', durationMin: 30, price: 15000, currency: 'crc' });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      serviceId = res.body[0].id;
      expect(res.body[0]).toMatchObject({ name: 'Control', durationMin: 30, price: '15000.00', currency: 'CRC', isVisible: true });
      const hidden = await owner.post('/services', { name: 'Interno', isVisible: false });
      expect(hidden.status).toBe(201);
      const list = await nutri.get('/services');
      expect(list.status).toBe(200);
      expect(list.body).toHaveLength(2);
    });

    it('cada profesional maneja su horario; la asistente maneja el de todos', async () => {
      const options = await owner.get('/appointments/options');
      expect(options.status, JSON.stringify(options.body)).toBe(200);
      const ownerId = options.body.ownMembershipId as string;
      expect(options.body.professionals.map((p: { membershipId: string }) => p.membershipId).sort()).toEqual([ownerId, nutriId].sort());

      const windows = [{ dayOfWeek: 1, startTime: '09:00', endTime: '12:00', slotMinutes: 30 }];
      expect((await nutri.put(`/appointments/availability/${ownerId}`, { windows })).status).toBe(403);
      const mine = await nutri.put(`/appointments/availability/${nutriId}`, { windows });
      expect(mine.status, JSON.stringify(mine.body)).toBe(200);
      expect(mine.body).toMatchObject({ membershipId: nutriId, timezone: TZ, windows });

      const byAssistant = await assistant.put(`/appointments/availability/${nutriId}`, {
        windows: [...windows, { dayOfWeek: 3, startTime: '14:00', endTime: '16:00' }],
      });
      expect(byAssistant.status, JSON.stringify(byAssistant.body)).toBe(200);
      expect(byAssistant.body.windows).toHaveLength(2);
      const overlap = await nutri.put(`/appointments/availability/${nutriId}`, {
        windows: [...windows, { dayOfWeek: 1, startTime: '11:00', endTime: '13:00' }],
      });
      expect(overlap.status).toBe(400);
    });
  });

  describe('solicitud desde el portal', () => {
    it('muestra el equipo del cliente y los espacios libres', async () => {
      const options = await ana.portal.get('/portal/appointments/options');
      expect(options.status, JSON.stringify(options.body)).toBe(200);
      expect(options.body.professionals).toEqual([expect.objectContaining({ membershipId: nutriId, hasAvailability: true })]);
      expect(options.body.services.map((s: { name: string }) => s.name)).toEqual(['Control']);
      expect(options.body.canRequest).toBe(true);

      const slots = await ana.portal.get(`/portal/appointments/slots?membershipId=${nutriId}&serviceId=${serviceId}&from=${monday}&to=${monday}`);
      expect(slots.status, JSON.stringify(slots.body)).toBe(200);
      expect(slots.body.durationMin).toBe(30);
      expect(slots.body.slots.map((s: { startsAt: string }) => s.startsAt)).toEqual(
        ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30'].map((h) => at(h)),
      );
    });

    it('la solicitud queda por confirmar y le avisa al profesional', async () => {
      const res = await ana.portal.post('/portal/appointments', { membershipId: nutriId, serviceId, startsAt: at('09:00'), notes: 'Primera vez' });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect(res.body).toMatchObject({ status: 'requested', clientName: 'Ana Citas', serviceName: 'Control', requestedByClient: true, endsAt: at('09:30') });
      anaAppointment = res.body.id;

      const notices = await inbox(nutri);
      expect(notices.find((n) => n.title === 'Nueva solicitud de cita')).toMatchObject({ category: 'appointments', url: '/app/agenda' });

      const slots = await ana.portal.get(`/portal/appointments/slots?membershipId=${nutriId}&serviceId=${serviceId}&from=${monday}&to=${monday}`);
      expect(slots.body.slots.map((s: { startsAt: string }) => s.startsAt)).not.toContain(at('09:00'));
    });

    it('no acepta un espacio ocupado, una hora fuera del horario ni a alguien fuera del equipo', async () => {
      expect((await beto.portal.post('/portal/appointments', { membershipId: nutriId, serviceId, startsAt: at('09:00') })).status).toBe(409);
      expect((await beto.portal.post('/portal/appointments', { membershipId: nutriId, serviceId, startsAt: at('09:10') })).status).toBe(409);
      expect((await beto.portal.post('/portal/appointments', { membershipId: nutriId, serviceId, startsAt: at('13:00') })).status).toBe(409);
      const options = await owner.get('/appointments/options');
      const res = await beto.portal.post('/portal/appointments', { membershipId: options.body.ownMembershipId, startsAt: at('09:00') });
      expect(res.status).toBe(400);
    });

    it('el profesional ve la solicitud, la confirma y el cliente recibe el aviso', async () => {
      const requests = await nutri.get('/appointments/requests');
      expect(requests.status).toBe(200);
      expect(requests.body.map((a: { id: string }) => a.id)).toEqual([anaAppointment]);

      const res = await nutri.post(`/appointments/${anaAppointment}/status`, { action: 'confirm' });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect(res.body.status).toBe('confirmed');
      expect((await nutri.post(`/appointments/${anaAppointment}/status`, { action: 'confirm' })).status).toBe(409);
      expect((await nutri.post(`/appointments/${anaAppointment}/status`, { action: 'complete' })).status).toBe(409);

      const notices = await inbox(ana.portal);
      const confirmed = notices.find((n) => n.title === 'Tu cita quedó confirmada');
      expect(confirmed).toMatchObject({ category: 'appointments', url: '/portal/citas' });
      // La hora termina en «a. m.» o «p. m.»: el aviso no lleva un segundo punto.
      expect(confirmed!.body).not.toMatch(/\.\.$/);
    });
  });

  describe('agenda del equipo', () => {
    it('crea citas confirmadas y no deja traslapar dos', async () => {
      const clash = await nutri.post('/appointments', { clientId: beto.id, membershipId: nutriId, startsAt: at('09:15'), durationMin: 30 });
      expect(clash.status).toBe(409);
      expect(clash.body.error.message).toContain('traslapa');

      const res = await nutri.post('/appointments', { clientId: beto.id, membershipId: nutriId, startsAt: at('10:00'), mode: 'online', meetingUrl: 'https://meet.example.com/beto' });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect(res.body).toMatchObject({ status: 'confirmed', endsAt: at('11:00'), mode: 'online', requestedByClient: false });
      betoAppointment = res.body.id;
      expect((await inbox(beto.portal)).some((n) => n.title === 'Tenés una cita')).toBe(true);

      const agenda = await nutri.get(`/appointments?from=${monday}&to=${addDaysIso(monday, 6)}`);
      expect(agenda.status, JSON.stringify(agenda.body)).toBe(200);
      expect(agenda.body.appointments.map((a: { clientName: string }) => a.clientName)).toEqual(['Ana Citas', 'Beto Citas']);
    });

    it('cada quien ve su agenda; con permiso de todo el equipo se ven las demás', async () => {
      const options = await owner.get('/appointments/options');
      const ownerId = options.body.ownMembershipId as string;
      expect((await nutri.get(`/appointments?from=${monday}&to=${monday}&membershipIds=${ownerId}`)).status).toBe(403);
      const all = await assistant.get(`/appointments?from=${monday}&to=${monday}&membershipIds=${ownerId},${nutriId}`);
      expect(all.status, JSON.stringify(all.body)).toBe(200);
      expect(all.body.appointments).toHaveLength(2);
      // La asistente agenda para la nutricionista.
      const res = await assistant.post('/appointments', { clientId: ana.id, membershipId: nutriId, startsAt: at('14:00', addDaysIso(monday, 2)) });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      // La nutricionista no agenda para el dueño.
      expect((await nutri.post('/appointments', { clientId: ana.id, membershipId: ownerId, startsAt: at('15:00') })).status).toBe(403);
    });

    it('mover una cita avisa al cliente y vuelve a dejar pendiente el recordatorio', async () => {
      await pg.query(`UPDATE appointments SET reminded_at = now() WHERE id = $1`, [betoAppointment]);
      const res = await nutri.patch(`/appointments/${betoAppointment}`, { startsAt: at('11:00') });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body).toMatchObject({ startsAt: at('11:00'), endsAt: at('12:00') });
      const { rows } = await pg.query(`SELECT reminded_at FROM appointments WHERE id = $1`, [betoAppointment]);
      expect(rows[0].reminded_at).toBeNull();
      expect((await inbox(beto.portal)).some((n) => n.title === 'Tu cita cambió')).toBe(true);
    });

    it('la ficha del cliente lista sus citas por página', async () => {
      // Tres citas pasadas para paginar.
      const { rows } = await pg.query(`SELECT organization_id FROM clients WHERE id = $1`, [beto.id]);
      for (const daysAgo of [3, 10, 20]) {
        await pg.query(
          `INSERT INTO appointments (organization_id, client_id, membership_id, starts_at, ends_at, status)
           VALUES ($1, $2, $3, now() - make_interval(days => $4), now() - make_interval(days => $4) + interval '1 hour', 'completed')`,
          [rows[0].organization_id, beto.id, nutriId, daysAgo],
        );
      }
      const first = await nutri.get(`/clients/${beto.id}/appointments?limit=2`);
      expect(first.status, JSON.stringify(first.body)).toBe(200);
      expect(first.body.upcoming.map((a: { id: string }) => a.id)).toEqual([betoAppointment]);
      expect(first.body.past).toHaveLength(2);
      expect(first.body.nextCursor).toBeTruthy();
      const second = await nutri.get(`/clients/${beto.id}/appointments?limit=2&cursor=${first.body.nextCursor}`);
      expect(second.body.upcoming).toEqual([]);
      expect(second.body.past).toHaveLength(1);
      expect(second.body.nextCursor).toBeNull();
      expect((await nutri.get(`/clients/${beto.id}/appointments?cursor=basura`)).status).toBe(400);
    });

    it('otra organización no ve ni toca las citas', async () => {
      expect((await other.get(`/clients/${ana.id}/appointments`)).status).toBe(404);
      expect((await other.post(`/appointments/${anaAppointment}/status`, { action: 'cancel' })).status).toBe(404);
      expect((await other.patch(`/appointments/${anaAppointment}`, { notes: 'x' })).status).toBe(404);
    });
  });

  describe('cancelaciones y recordatorio', () => {
    it('el cliente solo ve y cancela las suyas, y no a última hora', async () => {
      const list = await beto.portal.get('/portal/appointments');
      expect(list.status).toBe(200);
      expect(list.body.upcoming.map((a: { id: string }) => a.id)).toEqual([betoAppointment]);
      expect((await beto.portal.post(`/portal/appointments/${anaAppointment}/cancel`, {})).status).toBe(404);

      await pg.query(`UPDATE appointments SET starts_at = now() + interval '3 hours', ends_at = now() + interval '4 hours' WHERE id = $1`, [betoAppointment]);
      const late = await beto.portal.post(`/portal/appointments/${betoAppointment}/cancel`, {});
      expect(late.status).toBe(409);
      expect(late.body.error.message).toContain('24 horas');

      const ok = await ana.portal.post(`/portal/appointments/${anaAppointment}/cancel`, { reason: 'Me salió un viaje' });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      expect(ok.body).toMatchObject({ status: 'cancelled', cancelledReason: 'Me salió un viaje' });
      expect((await inbox(nutri)).find((n) => n.title === 'Se canceló una cita')?.body).toContain('Me salió un viaje');
    });

    it('el trabajador manda el recordatorio un día antes, una sola vez', async () => {
      expect(await appointments.remindDue()).toBeGreaterThanOrEqual(1);
      const notice = (await inbox(beto.portal)).find((n) => n.title === 'Tu cita es pronto');
      expect(notice).toMatchObject({ category: 'appointments', url: '/portal/citas' });
      expect(notice!.body).toContain('en línea');
      const before = (await inbox(beto.portal)).length;
      await appointments.remindDue();
      expect((await inbox(beto.portal)).length).toBe(before);
    });

    it('marcar atendida solo cuando ya empezó', async () => {
      await pg.query(`UPDATE appointments SET starts_at = now() - interval '1 hour', ends_at = now() WHERE id = $1`, [betoAppointment]);
      const res = await nutri.post(`/appointments/${betoAppointment}/status`, { action: 'complete' });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect(res.body.status).toBe('completed');
      expect((await nutri.patch(`/appointments/${betoAppointment}`, { notes: 'x' })).status).toBe(409);
    });
  });

  describe('horario con duración y almuerzo por profesional (D146)', () => {
    let trainer: Browser;
    let trainerId: string;
    let cami: { id: string; portal: Browser };
    // De 8 a. m. a 5 p. m., citas de 1 hora y almuerzo de 12 a 1 (el ejemplo de Saul).
    const day = { dayOfWeek: 1, startTime: '08:00', endTime: '17:00' };
    const lunch = { startTime: '12:00', endTime: '13:00' };

    beforeAll(async () => {
      const t = await inviteAndAccept(app, owner, slug, 'trainer', `entrena-${slug}@prueba.test`);
      trainer = t.b;
      trainerId = t.membershipId;
      cami = await portalFor(app, owner, slug, 'Cami');
      expect((await owner.post(`/clients/${cami.id}/care-team`, { membershipId: trainerId })).status).toBeLessThan(300);
    });

    it('el entrenador pone su horario, su almuerzo y cuánto dura cada cita', async () => {
      const res = await trainer.put(`/appointments/availability/${trainerId}`, { windows: [day], appointmentMinutes: 60, lunch });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body).toMatchObject({ appointmentMinutes: 60, lunch, windows: [{ ...day, slotMinutes: 60 }] });
      // No toca el de otra persona; la dueña sí.
      expect((await trainer.put(`/appointments/availability/${nutriId}`, { windows: [day], appointmentMinutes: 30 })).status).toBe(403);
      const byOwner = await owner.put(`/appointments/availability/${trainerId}`, { windows: [day, { ...day, dayOfWeek: 2 }] });
      expect(byOwner.status, JSON.stringify(byOwner.body)).toBe(200);
      // Sin mandar duración ni almuerzo, se quedan como estaban.
      expect(byOwner.body).toMatchObject({ appointmentMinutes: 60, lunch });
      expect(byOwner.body.windows).toHaveLength(2);
      const options = await owner.get('/appointments/options');
      expect(options.body.professionals.find((p: { membershipId: string }) => p.membershipId === trainerId)).toMatchObject({
        hasAvailability: true,
        appointmentMinutes: 60,
      });
    });

    it('rechaza un almuerzo al revés y un horario donde no cabe una cita', async () => {
      expect((await trainer.put(`/appointments/availability/${trainerId}`, { windows: [day], lunch: { startTime: '13:00', endTime: '12:00' } })).status).toBe(400);
      const short = await trainer.put(`/appointments/availability/${trainerId}`, { windows: [day, { dayOfWeek: 3, startTime: '08:00', endTime: '08:30' }] });
      expect(short.status).toBe(400);
      expect(short.body.error.fields['windows.1.endTime']).toContain('60 minutos');
    });

    it('el portal ofrece citas de 8 a 9, de 9 a 10… sin el almuerzo, aunque el servicio dure 30', async () => {
      const slots = await cami.portal.get(`/portal/appointments/slots?membershipId=${trainerId}&serviceId=${serviceId}&from=${monday}&to=${monday}`);
      expect(slots.status, JSON.stringify(slots.body)).toBe(200);
      expect(slots.body.durationMin).toBe(60);
      expect(slots.body.slots.map((s: { startsAt: string }) => s.startsAt)).toEqual(
        ['08:00', '09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00'].map((h) => at(h)),
      );
      expect((await cami.portal.post('/portal/appointments', { membershipId: trainerId, startsAt: at('12:00') })).status).toBe(409);
      const ok = await cami.portal.post('/portal/appointments', { membershipId: trainerId, serviceId, startsAt: at('13:00') });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      expect(ok.body.endsAt).toBe(at('14:00'));
    });

    it('una cita que agenda el equipo sin duración toma la del profesional', async () => {
      const res = await trainer.post('/appointments', { clientId: cami.id, membershipId: trainerId, serviceId, startsAt: at('08:00', addDaysIso(monday, 1)) });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect(res.body.endsAt).toBe(at('09:00', addDaysIso(monday, 1)));
    });

    it('ofrece los espacios de hoy que aún no empiezan, salvo que pida anticipación (D151)', async () => {
      const nowCr = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
      const todayDow = weekdayMondayZero(today) + 1;
      const allDay = { dayOfWeek: todayDow, startTime: '00:00', endTime: '23:59' };
      const put = await trainer.put(`/appointments/availability/${trainerId}`, { windows: [allDay], appointmentMinutes: 10, lunch: null, minNoticeMinutes: 0 });
      expect(put.status, JSON.stringify(put.body)).toBe(200);
      expect(put.body.minNoticeMinutes).toBe(0);
      const url = `/portal/appointments/slots?membershipId=${trainerId}&from=${today}&to=${today}`;
      const free = await cami.portal.get(url);
      expect(free.status, JSON.stringify(free.body)).toBe(200);
      if (nowCr < '23:40') {
        // El primero empieza dentro de los próximos 10 minutos.
        expect(free.body.slots.length).toBeGreaterThan(0);
        expect(Date.parse(free.body.slots[0].startsAt) - Date.now()).toBeLessThanOrEqual(10 * 60_000);
      }
      const day = await trainer.put(`/appointments/availability/${trainerId}`, { windows: [allDay], minNoticeMinutes: 1440 });
      expect(day.body).toMatchObject({ minNoticeMinutes: 1440, appointmentMinutes: 10 });
      expect((await cami.portal.get(url)).body.slots).toEqual([]);
      const options = await cami.portal.get('/portal/appointments/options');
      expect(options.body.professionals.find((p: { membershipId: string }) => p.membershipId === trainerId)).toMatchObject({ minNoticeMinutes: 1440 });
    });

    it('quitar el almuerzo y la duración vuelve al cálculo de antes', async () => {
      const res = await trainer.put(`/appointments/availability/${trainerId}`, { windows: [day], appointmentMinutes: null, lunch: null });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body).toMatchObject({ appointmentMinutes: null, lunch: null });
    });
  });
});
