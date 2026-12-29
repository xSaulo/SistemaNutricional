import type { INestApplication } from '@nestjs/common';
import { dateInZone, reminderDateOf } from '@sn/shared';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DispatchService } from '../src/modules/notifications/dispatch.service';
import { PushService } from '../src/modules/notifications/push.service';
import { QuestionnairesService } from '../src/modules/questionnaires/questionnaires.service';
import { RemindersService } from '../src/modules/reminders/reminders.service';
import { browser, createTestApp, lastMailTo, outbox, tokenFromMail, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization, PASSWORD } from './helpers';
import { ownerUrl, TEST_DB } from './test-env';

const TZ = 'America/Costa_Rica';
const today = dateInZone(TZ);

type Rule = { id: string; itemType: string; refId: string | null; title: string; timeOfDay: string; daysOfWeek: number; graceMinutes: number; source: string; isActive: boolean; nextFireAt: string | null };
type Notice = { id: string; category: string; title: string; body: string | null; url: string | null; readAt: string | null };

async function portalFor(app: INestApplication, inviter: Browser, slug: string, firstName: string): Promise<{ id: string; email: string; portal: Browser }> {
  const email = `${uniq('cli')}@prueba.test`;
  const c = await inviter.post('/clients', { firstName, lastName: 'Avisos', email });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  expect((await inviter.post(`/clients/${c.body.id}/portal-invitation`)).status).toBe(204);
  const portal = browser(app, slug);
  const token = tokenFromMail(lastMailTo(app, email).text);
  expect((await portal.post('/auth/accept-invitation', { token, password: PASSWORD })).status).toBe(200);
  return { id: c.body.id, email, portal };
}

const meals = [
  { mealType: 'breakfast', name: 'Desayuno', scheduledTime: '07:00', exchanges: { starch: 2 }, options: [] },
  { mealType: 'lunch', name: 'Almuerzo', scheduledTime: '12:30', exchanges: { vegetable: 2 }, options: [] },
  { mealType: 'dinner', name: 'Cena', exchanges: { protein: 1 }, options: [] },
];

describe('Recordatorios y avisos', () => {
  let app: INestApplication;
  let pg: Client;
  let slug: string;
  let nutri: Browser;
  let assistant: Browser;
  let other: Browser;
  let ana: { id: string; email: string; portal: Browser };
  let rules: Rule[];
  let reminders: RemindersService;
  let dispatch: DispatchService;
  let push: PushService;

  const rule = (title: string) => rules.find((r) => r.title === title)!;
  const inbox = async (b: Browser): Promise<Notice[]> => {
    const res = await b.get('/notifications');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.items;
  };
  /** Pone un recordatorio a sonar ya (hace un minuto). */
  const due = async (id: string, minutesAgo = 1) => {
    await pg.query(`UPDATE reminder_rules SET next_fire_at = now() - make_interval(mins => $2) WHERE id = $1`, [id, minutesAgo]);
    const { rows } = await pg.query(`SELECT next_fire_at FROM reminder_rules WHERE id = $1`, [id]);
    return rows[0].next_fire_at as Date;
  };

  /** Vuelve a sonar «Estirar» hoy (la llave de un aviso por día se libera para la prueba). */
  const refire = async () => {
    await pg.query(`UPDATE notifications SET dedupe_key = NULL WHERE client_id = $1 AND title = 'Estirar'`, [ana.id]);
    await due(rule('Estirar').id);
    await reminders.fireDue();
  };

  beforeAll(async () => {
    app = await createTestApp();
    reminders = app.get(RemindersService);
    dispatch = app.get(DispatchService);
    push = app.get(PushService);
    pg = new Client({ connectionString: ownerUrl(TEST_DB) });
    await pg.connect();
    slug = uniq('avi');
    const owner = await newOrganization(app, slug);
    nutri = (await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`)).b;
    assistant = (await inviteAndAccept(app, owner, slug, 'assistant', `asist-${slug}@prueba.test`)).b;
    other = await newOrganization(app, uniq('avi-otra'));
    ana = await portalFor(app, nutri, slug, 'Ana');
  });

  afterAll(async () => {
    await pg?.end();
    await app?.close();
  });

  describe('recordatorios del plan', () => {
    it('al publicar el plan se crea un recordatorio por comida y suplemento con hora, y se le avisa al cliente', async () => {
      const created = await nutri.post(`/clients/${ana.id}/meal-plans`, {});
      const saved = await nutri.put(`/clients/${ana.id}/meal-plans/${created.body.id}`, {
        title: 'Plan con horas',
        planType: 'exchanges',
        validFrom: today,
        meals,
        supplements: [{ name: 'Vitamina D', dose: '1000 UI', scheduledTime: '08:00' }],
      });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      expect((await nutri.post(`/clients/${ana.id}/meal-plans/${created.body.id}/publish`)).status).toBe(201);

      const list = await nutri.get(`/clients/${ana.id}/reminders`);
      expect(list.status, JSON.stringify(list.body)).toBe(200);
      expect(list.body.hasPortalAccess).toBe(true);
      rules = list.body.rules;
      expect(rules.map((r) => [r.title, r.itemType, r.timeOfDay, r.source])).toEqual([
        ['Desayuno', 'meal', '07:00', 'plan'],
        ['Vitamina D', 'supplement', '08:00', 'plan'],
        ['Almuerzo', 'meal', '12:30', 'plan'],
      ]);
      for (const r of rules) expect(new Date(r.nextFireAt!).getTime()).toBeGreaterThan(Date.now());

      const notices = await inbox(ana.portal);
      expect(notices[0]).toMatchObject({ category: 'plans', title: 'Tenés un plan alimenticio nuevo', url: '/portal/dieta', readAt: null });
    });

    it('el cliente los ajusta en su portal: apaga, da margen y agrega uno propio; los del plan no se borran ni se renombran', async () => {
      let res = await ana.portal.patch(`/portal/reminders/${rule('Almuerzo').id}`, { isActive: false });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      rules = res.body.rules;
      expect(rule('Almuerzo')).toMatchObject({ isActive: false, nextFireAt: null });

      res = await ana.portal.patch(`/portal/reminders/${rule('Desayuno').id}`, { graceMinutes: 30 });
      rules = res.body.rules;
      expect(rule('Desayuno').graceMinutes).toBe(30);

      expect((await ana.portal.patch(`/portal/reminders/${rule('Desayuno').id}`, { title: 'Otro' })).status).toBe(400);
      expect((await ana.portal.delete(`/portal/reminders/${rule('Desayuno').id}`)).status).toBe(409);
      // Solo agua o propios a mano.
      expect((await ana.portal.post('/portal/reminders', { itemType: 'meal', title: 'Merienda', timeOfDay: '16:00' })).status).toBe(400);

      res = await ana.portal.post('/portal/reminders', { itemType: 'custom', title: 'Estirar', timeOfDay: '21:00', daysOfWeek: 31 });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      rules = res.body.rules;
      expect(rule('Estirar')).toMatchObject({ source: 'manual', daysOfWeek: 31, isActive: true });
      const temp = await ana.portal.post('/portal/reminders', { itemType: 'water', title: 'Agua', timeOfDay: '10:00' });
      const water = temp.body.rules.find((r: Rule) => r.title === 'Agua');
      expect((await ana.portal.delete(`/portal/reminders/${water.id}`)).status).toBe(200);
    });

    it('una versión nueva del plan rehace los recordatorios y conserva lo que el cliente apagó', async () => {
      const plans = await nutri.get(`/clients/${ana.id}/meal-plans`);
      const published = plans.body.find((p: { status: string }) => p.status === 'active');
      const draft = await nutri.post(`/clients/${ana.id}/meal-plans`, { fromId: published.id });
      expect(draft.status, JSON.stringify(draft.body)).toBe(201);
      const saved = await nutri.put(`/clients/${ana.id}/meal-plans/${draft.body.id}`, {
        title: 'Plan con horas v2',
        planType: 'exchanges',
        validFrom: today,
        meals: [{ ...meals[0], scheduledTime: '06:45' }, meals[1], { ...meals[2], scheduledTime: '19:00' }],
        supplements: [],
      });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      expect((await nutri.post(`/clients/${ana.id}/meal-plans/${draft.body.id}/publish`)).status).toBe(201);

      rules = (await ana.portal.get('/portal/reminders')).body.rules;
      // El suplemento ya no depende del plan: vive en «Medicamentos y suplementos» (D156).
      expect(rules.map((r) => [r.title, r.timeOfDay, r.isActive])).toEqual([
        ['Desayuno', '06:45', true],
        ['Vitamina D', '08:00', true],
        ['Almuerzo', '12:30', false],
        ['Cena', '19:00', true],
        ['Estirar', '21:00', true],
      ]);
      expect(rule('Desayuno').graceMinutes).toBe(30);

      // «Ya no lo toma» quita su recordatorio; volver a tomarlo a otra hora lo trae a esa hora.
      const [vitamin] = (await nutri.get(`/clients/${ana.id}/medications`)).body;
      expect((await nutri.patch(`/clients/${ana.id}/medications/${vitamin.id}`, { isActive: false })).status).toBe(200);
      rules = (await ana.portal.get('/portal/reminders')).body.rules;
      expect(rules.some((r) => r.title === 'Vitamina D')).toBe(false);
      expect((await nutri.patch(`/clients/${ana.id}/medications/${vitamin.id}`, { isActive: true, scheduledTime: '09:00' })).status).toBe(200);
      rules = (await ana.portal.get('/portal/reminders')).body.rules;
      expect(rule('Vitamina D')).toMatchObject({ itemType: 'supplement', timeOfDay: '09:00', source: 'plan' });
    });

    it('el equipo necesita el permiso y otra organización no los ve', async () => {
      expect((await assistant.get(`/clients/${ana.id}/reminders`)).status).toBe(403);
      expect((await other.get(`/clients/${ana.id}/reminders`)).status).toBe(404);
      const res = await nutri.patch(`/clients/${ana.id}/reminders/${rule('Cena').id}`, { timeOfDay: '19:30' });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.rules.find((r: Rule) => r.title === 'Cena').timeOfDay).toBe('19:30');
    });
  });

  describe('el trabajador', () => {
    it('manda el recordatorio que tocaba, una sola vez, y lo corre a su próxima hora', async () => {
      const fireAt = await due(rule('Estirar').id);
      expect(await reminders.fireDue()).toBeGreaterThanOrEqual(1);
      let notices = await inbox(ana.portal);
      expect(notices.filter((n) => n.title === 'Estirar')).toHaveLength(1);
      expect(notices[0]).toMatchObject({ category: 'reminders' });
      const { rows } = await pg.query(`SELECT next_fire_at FROM reminder_rules WHERE id = $1`, [rule('Estirar').id]);
      expect(rows[0].next_fire_at.getTime()).toBeGreaterThan(Date.now());

      // La misma hora otra vez (por ejemplo, dos trabajadores) no repite el aviso.
      await pg.query(`UPDATE reminder_rules SET next_fire_at = $2 WHERE id = $1`, [rule('Estirar').id, fireAt]);
      await reminders.fireDue();
      notices = await inbox(ana.portal);
      expect(notices.filter((n) => n.title === 'Estirar')).toHaveLength(1);
    });

    it('no avisa lo que ya marcó, ni lo que se atrasó horas', async () => {
      const fireAt = await due(rule('Cena').id);
      const date = reminderDateOf(fireAt, 0, TZ);
      const day = await ana.portal.get(`/portal/checklist?date=${date}`);
      const cena = day.body.meals.find((m: { name: string }) => m.name === 'Cena');
      if (cena) {
        expect((await ana.portal.post('/portal/checklist/marks', { date, itemType: 'meal', refId: cena.id })).status).toBe(200);
        await reminders.fireDue();
        expect((await inbox(ana.portal)).some((n) => n.title === 'Cena')).toBe(false);
      }

      await due(rule('Desayuno').id, 180);
      await reminders.fireDue();
      expect((await inbox(ana.portal)).some((n) => n.title === 'Desayuno')).toBe(false);
      const { rows } = await pg.query(`SELECT next_fire_at FROM reminder_rules WHERE id = $1`, [rule('Desayuno').id]);
      expect(rows[0].next_fire_at.getTime()).toBeGreaterThan(Date.now());
    });

    it('manda por push a los dispositivos; si ninguno responde y quiere correo, por correo; si no, queda en la bandeja', async () => {
      const config = await ana.portal.get('/notifications/push');
      expect(config.body).toMatchObject({ enabled: true });
      const ok = { endpoint: 'https://push.example.com/ok/ana-1', keys: { p256dh: 'p256dh-de-prueba', auth: 'auth-de-prueba' } };
      const gone = { endpoint: 'https://push.example.com/gone/ana-2', keys: { p256dh: 'p256dh-de-prueba', auth: 'auth-de-prueba' } };
      expect((await ana.portal.post('/notifications/push/subscriptions', ok)).status).toBe(204);
      expect((await ana.portal.post('/notifications/push/subscriptions', gone)).status).toBe(204);

      await dispatch.dispatchDue();
      expect(push.outbox.filter((m) => m.endpoint === ok.endpoint).map((m) => m.payload.title)).toEqual(
        expect.arrayContaining(['Estirar', 'Tenés un plan alimenticio nuevo']),
      );
      const sent = push.outbox.find((m) => m.payload.title === 'Estirar')!;
      expect(sent.payload.url).toMatch(new RegExp(`^http://${slug}\\.localhost:5173/portal`));
      let { rows } = await pg.query(`SELECT endpoint, revoked_at FROM push_subscriptions WHERE endpoint = ANY($1)`, [[ok.endpoint, gone.endpoint]]);
      expect(rows.find((r) => r.endpoint === gone.endpoint).revoked_at).not.toBeNull();
      expect(rows.find((r) => r.endpoint === ok.endpoint).revoked_at).toBeNull();
      ({ rows } = await pg.query(`SELECT channel, status FROM notifications WHERE client_id = $1 AND title = 'Estirar'`, [ana.id]));
      expect(rows).toEqual([{ channel: 'push', status: 'sent' }]);

      // Sin push y con correo encendido para recordatorios: va por correo.
      expect((await ana.portal.post('/notifications/push/unsubscribe', { endpoint: ok.endpoint })).status).toBe(204);
      const prefs = await ana.portal.put('/notifications/preferences', { preferences: [{ category: 'reminders', push: true, email: true }] });
      expect(prefs.status, JSON.stringify(prefs.body)).toBe(200);
      expect(prefs.body.find((p: { category: string }) => p.category === 'reminders')).toMatchObject({ push: true, email: true });
      await refire();
      const mailsBefore = outbox(app).length;
      await dispatch.dispatchDue();
      const mail = outbox(app)
        .slice(mailsBefore)
        .find((m) => m.to === ana.email);
      expect(mail, JSON.stringify(outbox(app).slice(mailsBefore))).toBeTruthy();
      expect(mail!.subject).toContain('Estirar');

      // Con correo apagado: solo la bandeja.
      await ana.portal.put('/notifications/preferences', { preferences: [{ category: 'reminders', push: true, email: false }] });
      await refire();
      await dispatch.dispatchDue();
      ({ rows } = await pg.query(`SELECT channel, status FROM notifications WHERE client_id = $1 AND title = 'Estirar' ORDER BY created_at`, [ana.id]));
      expect(rows.map((r) => r.channel)).toEqual(['push', 'email', 'in_app']);
      expect(rows.every((r) => r.status === 'sent')).toBe(true);
    });
  });

  describe('bandeja', () => {
    it('cuenta los no leídos, marca leídos y cada cuenta ve solo los suyos', async () => {
      const count = await ana.portal.get('/notifications/unread-count');
      expect(count.body.count).toBeGreaterThanOrEqual(3);
      const notices = await inbox(ana.portal);
      expect((await ana.portal.post(`/notifications/${notices[0]!.id}/read`)).status).toBe(204);
      expect((await ana.portal.get('/notifications/unread-count')).body.count).toBe(count.body.count - 1);
      expect((await ana.portal.get('/notifications?unread=true')).body.items.some((n: Notice) => n.id === notices[0]!.id)).toBe(false);

      // Otra cuenta no puede marcar ni ver los avisos de Ana.
      expect((await nutri.post(`/notifications/${notices[1]!.id}/read`)).status).toBe(404);
      expect((await inbox(nutri)).some((n) => n.id === notices[1]!.id)).toBe(false);

      expect((await ana.portal.post('/notifications/read-all')).status).toBe(204);
      expect((await ana.portal.get('/notifications/unread-count')).body.count).toBe(0);

      // Paginación por cursor.
      const page = await ana.portal.get('/notifications?limit=2');
      expect(page.body.items).toHaveLength(2);
      const next = await ana.portal.get(`/notifications?limit=2&cursor=${page.body.nextCursor}`);
      expect(next.body.items[0].id).not.toBe(page.body.items[0].id);
    });
  });

  describe('cuestionario', () => {
    it('avisa al cliente cuando le llega y al equipo cuando lo contesta', async () => {
      const templates = await nutri.get('/questionnaire-templates');
      const platform = templates.body.find((t: { isPlatform: boolean }) => t.isPlatform);
      const schedule = await nutri.put(`/clients/${ana.id}/questionnaire/schedule`, { templateId: platform.id, dayOfWeek: 1, sendTime: '08:00' });
      expect(schedule.status, JSON.stringify(schedule.body)).toBe(200);
      expect((await nutri.post(`/clients/${ana.id}/questionnaire/send-now`)).status).toBe(201);
      expect((await inbox(ana.portal))[0]).toMatchObject({ category: 'questionnaires', title: 'Tenés un cuestionario nuevo', url: '/portal/cuestionario' });

      const portal = await ana.portal.get('/portal/questionnaire');
      const current = portal.body.current;
      const answers = current.questions.map((q: { id: string; questionType: string }) => ({
        questionId: q.id,
        value: q.questionType === 'scale' ? 7 : q.questionType === 'yes_no' ? true : q.questionType === 'single_choice' ? 'Bien' : 'Todo bien',
      }));
      expect((await ana.portal.put(`/portal/questionnaire/responses/${current.id}`, { answers })).status).toBe(200);
      const team = await inbox(nutri);
      expect(team[0]).toMatchObject({ category: 'questionnaires', title: 'Ana Avisos contestó su cuestionario' });
      expect(team[0]!.url).toContain(`/app/clientes/${ana.id}`);

      // Corregir antes del plazo no vuelve a avisar.
      expect((await ana.portal.put(`/portal/questionnaire/responses/${current.id}`, { answers })).status).toBe(200);
      expect((await inbox(nutri)).filter((n) => n.title.includes('contestó'))).toHaveLength(1);
    });

    it('el trabajador crea el cuestionario a su hora, avisa y vence los que pasaron el plazo', async () => {
      const beto = await portalFor(app, nutri, slug, 'Beto');
      const templates = await nutri.get('/questionnaire-templates');
      const platform = templates.body.find((t: { isPlatform: boolean }) => t.isPlatform);
      const isoDay = ((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
      expect((await nutri.put(`/clients/${beto.id}/questionnaire/schedule`, { templateId: platform.id, dayOfWeek: isoDay, sendTime: '00:00', responseWindowHours: 336 })).status).toBe(200);
      await pg.query(
        `UPDATE client_questionnaire_schedules SET created_at = now() - interval '2 days', starts_on = starts_on - 1, next_send_at = now() - interval '1 minute' WHERE client_id = $1`,
        [beto.id],
      );
      expect(await app.get(QuestionnairesService).sendDue()).toBeGreaterThanOrEqual(1);
      const { rows } = await pg.query(`SELECT id, status FROM questionnaire_responses WHERE client_id = $1`, [beto.id]);
      expect(rows).toEqual([expect.objectContaining({ status: 'pending' })]);
      expect((await inbox(beto.portal)).filter((n) => n.title === 'Tenés un cuestionario nuevo')).toHaveLength(1);

      await pg.query(`UPDATE questionnaire_responses SET due_at = now() - interval '1 minute' WHERE id = $1`, [rows[0].id]);
      await app.get(QuestionnairesService).sendDue();
      const after = await pg.query(`SELECT status FROM questionnaire_responses WHERE id = $1`, [rows[0].id]);
      expect(after.rows[0].status).toBe('expired');
    });
  });
});
