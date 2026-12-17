import type { INestApplication } from '@nestjs/common';
import { dateInZone, periodStartFor, weekdayMondayZero } from '@sn/shared';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { browser, createTestApp, lastMailTo, tokenFromMail, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization, PASSWORD } from './helpers';
import { ownerUrl, TEST_DB } from './test-env';

const today = dateInZone('America/Costa_Rica');
const todayIso = weekdayMondayZero(today) + 1;

type Question = { id: string; key: string; prompt: string; questionType: string };
type Template = { id: string; familyId: string; isPlatform: boolean; name: string; version: number; status: string; draftId: string | null; clientCount: number; questions: Question[] };
type Response = {
  id: string;
  status: string;
  periodStart: string;
  editable: boolean;
  templateVersion: number;
  reviewedAt: string | null;
  professionalNotes: string | null;
  questions: Question[];
  answers: Record<string, unknown>;
};

async function portalFor(app: INestApplication, inviter: Browser, slug: string, firstName: string, careTeam: string[]): Promise<{ id: string; portal: Browser }> {
  const email = `${uniq('cli')}@prueba.test`;
  const c = await inviter.post('/clients', { firstName, lastName: 'Semana', email });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  for (const membershipId of careTeam) expect((await inviter.post(`/clients/${c.body.id}/care-team`, { membershipId })).status).toBeLessThan(300);
  expect((await inviter.post(`/clients/${c.body.id}/portal-invitation`)).status).toBe(204);
  const portal = browser(app, slug);
  const token = tokenFromMail(lastMailTo(app, email).text);
  expect((await portal.post('/auth/accept-invitation', { token, password: PASSWORD })).status).toBe(200);
  return { id: c.body.id, portal };
}

/** Respuestas válidas para todas las preguntas de un cuestionario. */
function answersFor(questions: Question[], scale = 7): { questionId: string; value: unknown }[] {
  return questions.map((q) => ({
    questionId: q.id,
    value: q.questionType === 'scale' ? scale : q.questionType === 'yes_no' ? true : q.questionType === 'single_choice' ? 'Bien' : `Respuesta a ${q.key}`,
  }));
}

describe('Cuestionario semanal', () => {
  let app: INestApplication;
  let pg: Client;
  let slug: string;
  let owner: Browser;
  let trainer: Browser;
  let nutri: Browser;
  let other: Browser;
  let ana: { id: string; portal: Browser };
  let beto: { id: string; portal: Browser };
  let platform: Template;
  let own: Template;

  beforeAll(async () => {
    app = await createTestApp();
    pg = new Client({ connectionString: ownerUrl(TEST_DB) });
    await pg.connect();
    slug = uniq('cue');
    owner = await newOrganization(app, slug);
    const t = await inviteAndAccept(app, owner, slug, 'trainer', `entre-${slug}@prueba.test`);
    const n = await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`);
    trainer = t.b;
    nutri = n.b;
    other = await newOrganization(app, uniq('cue-otra'));
    ana = await portalFor(app, owner, slug, 'Ana', [t.membershipId]);
    beto = await portalFor(app, owner, slug, 'Beto', [n.membershipId]);
  });

  afterAll(async () => {
    await pg?.end();
    await app?.close();
  });

  describe('plantillas', () => {
    it('trae la plantilla inicial de la plataforma, que no se edita', async () => {
      const list = await nutri.get('/questionnaire-templates');
      expect(list.status).toBe(200);
      const summary = list.body.find((t: Template) => t.isPlatform);
      expect(summary).toMatchObject({ name: 'Cuestionario semanal', status: 'published', questionCount: 8 });
      platform = (await nutri.get(`/questionnaire-templates/${summary.id}`)).body;
      expect(platform.questions.map((q) => q.key)).toEqual([
        'feeling',
        'energy',
        'sleep_quality',
        'plan_adherence',
        'training_adherence',
        'difficulties',
        'improvements',
        'comments',
      ]);
      expect((await nutri.put(`/questionnaire-templates/${platform.id}`, { name: 'X', questions: [{ prompt: 'A', questionType: 'text' }] })).status).toBe(409);
      expect((await nutri.post(`/questionnaire-templates/${platform.id}/new-version`)).status).toBe(409);
    });

    it('copia, edita y publica una plantilla propia; otra organización no la ve', async () => {
      const copy = await nutri.post('/questionnaire-templates', { fromId: platform.id, name: 'Seguimiento Fit' });
      expect(copy.status, JSON.stringify(copy.body)).toBe(201);
      expect(copy.body).toMatchObject({ status: 'draft', version: 1, isPlatform: false });
      expect(copy.body.questions).toHaveLength(8);

      const questions = copy.body.questions
        .filter((q: Question) => q.key !== 'comments')
        .map((q: Question & Record<string, unknown>) => ({ key: q.key, prompt: q.prompt, questionType: q.questionType, scaleMin: q.scaleMin, scaleMax: q.scaleMax, isRequired: q.isRequired }));
      questions.push({ prompt: '¿Tomaste suficiente agua?', questionType: 'yes_no', isRequired: true });
      const bad = await nutri.put(`/questionnaire-templates/${copy.body.id}`, {
        name: 'Seguimiento Fit',
        questions: [...questions, { prompt: '¿Qué día entrenaste?', questionType: 'multiple_choice', options: ['Lunes'] }],
      });
      expect(bad.status).toBe(400);
      expect(bad.body.error.fields['questions.8.options']).toBeTruthy();

      const saved = await nutri.put(`/questionnaire-templates/${copy.body.id}`, { name: 'Seguimiento Fit', description: 'El nuestro', questions });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      expect(saved.body.questions.at(-1).key).toBe('tomaste_suficiente_agua');

      const published = await nutri.post(`/questionnaire-templates/${copy.body.id}/publish`);
      expect(published.status).toBe(200);
      own = published.body;
      expect(own.status).toBe('published');
      expect((await nutri.put(`/questionnaire-templates/${own.id}`, { name: 'Y', questions })).status).toBe(409);

      expect((await other.get(`/questionnaire-templates/${own.id}`)).status).toBe(404);
      expect((await other.get('/questionnaire-templates')).body.map((t: Template) => t.id)).not.toContain(own.id);
    });

    it('el cliente no ve las plantillas', async () => {
      expect((await ana.portal.get('/questionnaire-templates')).status).toBe(403);
    });
  });

  describe('horario y respuestas', () => {
    let current: Response;

    it('configura el horario del cliente; los envíos de antes no salen solos', async () => {
      const bad = await trainer.put(`/clients/${ana.id}/questionnaire/schedule`, { templateId: own.id, dayOfWeek: 9, sendTime: '8' });
      expect(bad.status).toBe(400);
      expect(Object.keys(bad.body.error.fields)).toEqual(expect.arrayContaining(['dayOfWeek', 'sendTime']));
      const draft = await nutri.post('/questionnaire-templates', { name: 'Borrador' });
      expect((await trainer.put(`/clients/${ana.id}/questionnaire/schedule`, { templateId: draft.body.id, dayOfWeek: 1, sendTime: '08:00' })).status).toBe(400);
      expect((await nutri.post(`/questionnaire-templates/${draft.body.id}/retire`)).body.deleted).toBe(true);

      const saved = await trainer.put(`/clients/${ana.id}/questionnaire/schedule`, {
        templateId: own.id,
        dayOfWeek: todayIso,
        sendTime: '00:00',
        responseWindowHours: 336,
      });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      expect(saved.body.schedule).toMatchObject({ templateId: own.id, dayOfWeek: todayIso, sendTime: '00:00', everyNWeeks: 1, startsOn: today, isActive: true });
      expect(new Date(saved.body.schedule.nextSendAt).getTime()).toBeGreaterThan(Date.now());
      // Hoy a las 00:00 pasó antes de que existiera el horario.
      expect(saved.body.latest).toBeNull();
      expect((await ana.portal.get('/portal/questionnaire')).body).toMatchObject({ current: null, hasSchedule: true });
    });

    it('cuando le toca, el cuestionario aparece en el portal', async () => {
      await pg.query(
        `UPDATE client_questionnaire_schedules SET created_at = now() - interval '2 days', starts_on = starts_on - 1, next_send_at = now() - interval '1 minute' WHERE client_id = $1`,
        [ana.id],
      );
      const portal = await ana.portal.get('/portal/questionnaire');
      expect(portal.status).toBe(200);
      current = portal.body.current;
      expect(current).toMatchObject({ status: 'pending', periodStart: periodStartFor(today), editable: true, professionalNotes: null });
      expect(current.questions).toHaveLength(8);
      expect(new Date(portal.body.nextSendAt).getTime()).toBeGreaterThan(Date.now());
      // Leer otra vez no crea otro.
      expect((await ana.portal.get('/portal/questionnaire')).body.current.id).toBe(current.id);
    });

    it('el cliente contesta: las obligatorias se piden y puede corregir hasta que lo revisen', async () => {
      const missing = await ana.portal.put(`/portal/questionnaire/responses/${current.id}`, { answers: [] });
      expect(missing.status).toBe(400);
      const required = current.questions.filter((q) => ['feeling', 'energy', 'sleep_quality', 'plan_adherence', 'tomaste_suficiente_agua'].includes(q.key));
      expect(Object.keys(missing.body.error.fields).sort()).toEqual(required.map((q) => q.id).sort());

      const outOfRange = await ana.portal.put(`/portal/questionnaire/responses/${current.id}`, {
        answers: answersFor(current.questions).map((a) => (a.questionId === required[0]!.id ? { ...a, value: 11 } : a)),
      });
      expect(outOfRange.status).toBe(400);

      const sent = await ana.portal.put(`/portal/questionnaire/responses/${current.id}`, { answers: answersFor(current.questions, 6) });
      expect(sent.status, JSON.stringify(sent.body)).toBe(200);
      expect(sent.body).toMatchObject({ status: 'submitted', editable: true });
      const fixed = await ana.portal.put(`/portal/questionnaire/responses/${current.id}`, { answers: answersFor(current.questions, 8) });
      expect(fixed.status).toBe(200);
      const energy = current.questions.find((q) => q.key === 'energy')!;
      const water = current.questions.find((q) => q.key === 'tomaste_suficiente_agua')!;
      expect(fixed.body.answers[energy.id]).toBe(8);
      expect(fixed.body.answers[water.id]).toBe(true);

      const history = await ana.portal.get('/portal/questionnaire/history');
      expect(history.body.items.map((r: Response) => r.id)).toEqual([current.id]);
      // Otro cliente no lo ve.
      expect((await beto.portal.get(`/portal/questionnaire/responses/${current.id}`)).status).toBe(404);
    });

    it('el profesional lo ve por revisar, compara semanas y lo revisa', async () => {
      const inbox = await trainer.get('/questionnaire-reviews');
      expect(inbox.status).toBe(200);
      expect(inbox.body.items).toEqual([expect.objectContaining({ id: current.id, clientName: 'Ana Semana', status: 'submitted' })]);
      // La nutricionista no atiende a Ana; el dueño ve a todos; otra organización no ve nada.
      expect((await nutri.get('/questionnaire-reviews')).body.items.map((r: Response) => r.id)).not.toContain(current.id);
      expect((await owner.get('/questionnaire-reviews')).body.items.map((r: Response) => r.id)).toContain(current.id);
      expect((await other.get('/questionnaire-reviews')).body.items).toHaveLength(0);
      expect((await nutri.get(`/clients/${ana.id}/questionnaire`)).status).toBe(404);

      const overview = await trainer.get(`/clients/${ana.id}/questionnaire`);
      expect(overview.body).toMatchObject({ toReview: 1, latest: { id: current.id, status: 'submitted' } });

      const compare = await trainer.get(`/clients/${ana.id}/questionnaire/compare?weeks=4`);
      expect(compare.status).toBe(200);
      expect(compare.body.questions.map((q: Question) => q.key)).toContain('tomaste_suficiente_agua');
      expect(compare.body.responses).toEqual([expect.objectContaining({ id: current.id, answers: expect.objectContaining({ energy: 8, sleep_quality: 8 }) })]);

      const reviewed = await trainer.post(`/clients/${ana.id}/questionnaire/responses/${current.id}/review`, { notes: 'Subir la proteína en la cena.' });
      expect(reviewed.status).toBe(200);
      expect(reviewed.body).toMatchObject({ professionalNotes: 'Subir la proteína en la cena.', reviewedByName: expect.any(String) });
      expect((await trainer.get('/questionnaire-reviews')).body.items).toHaveLength(0);

      // El cliente no ve las notas y ya no puede cambiarlo.
      const mine = await ana.portal.get(`/portal/questionnaire/responses/${current.id}`);
      expect(mine.body).toMatchObject({ professionalNotes: null, editable: false });
      expect((await ana.portal.put(`/portal/questionnaire/responses/${current.id}`, { answers: answersFor(current.questions) })).status).toBe(409);
      expect((await ana.portal.get('/portal/questionnaire')).body.current).toBeNull();
      // Esta semana ya está contestada.
      expect((await trainer.post(`/clients/${ana.id}/questionnaire/send-now`)).status).toBe(409);
    });

    it('vence al pasar el plazo y se puede reenviar', async () => {
      expect((await nutri.post(`/clients/${beto.id}/questionnaire/send-now`)).status).toBe(409); // sin horario
      expect((await nutri.put(`/clients/${beto.id}/questionnaire/schedule`, { templateId: platform.id, dayOfWeek: 1, sendTime: '08:00', responseWindowHours: 24 })).status).toBe(200);
      const sent = await nutri.post(`/clients/${beto.id}/questionnaire/send-now`);
      expect(sent.status, JSON.stringify(sent.body)).toBe(201);
      expect(sent.body).toMatchObject({ status: 'pending', periodStart: periodStartFor(today), templateVersion: 1 });
      expect((await nutri.post(`/clients/${beto.id}/questionnaire/send-now`)).status).toBe(409);

      await pg.query(`UPDATE questionnaire_responses SET sent_at = now() - interval '2 days', due_at = now() - interval '1 minute' WHERE id = $1`, [sent.body.id]);
      expect((await beto.portal.get('/portal/questionnaire')).body.current).toBeNull();
      const history = await nutri.get(`/clients/${beto.id}/questionnaire/responses`);
      expect(history.body.items[0]).toMatchObject({ id: sent.body.id, status: 'expired', editable: false });
      expect((await beto.portal.put(`/portal/questionnaire/responses/${sent.body.id}`, { answers: answersFor(sent.body.questions) })).status).toBe(409);

      const again = await nutri.post(`/clients/${beto.id}/questionnaire/send-now`);
      expect(again.status).toBe(201);
      expect(again.body).toMatchObject({ id: sent.body.id, status: 'pending', editable: true });
      expect((await beto.portal.get('/portal/questionnaire')).body.current.id).toBe(sent.body.id);
    });

    it('una versión nueva pasa a los clientes que usaban la anterior, y lo usado no se archiva', async () => {
      expect((await nutri.post(`/questionnaire-templates/${own.id}/retire`)).status).toBe(409);
      const v2 = await nutri.post(`/questionnaire-templates/${own.id}/new-version`);
      expect(v2.status).toBe(201);
      expect(v2.body).toMatchObject({ familyId: own.familyId, version: 2, status: 'draft' });
      expect((await nutri.post(`/questionnaire-templates/${own.id}/new-version`)).body.id).toBe(v2.body.id);
      const listed = (await nutri.get('/questionnaire-templates')).body.find((t: Template) => t.familyId === own.familyId);
      expect(listed).toMatchObject({ id: own.id, draftId: v2.body.id, clientCount: 1 });

      const questions = v2.body.questions.map((q: Question & Record<string, unknown>) => ({ key: q.key, prompt: q.prompt, questionType: q.questionType, scaleMin: q.scaleMin, scaleMax: q.scaleMax, isRequired: q.isRequired }));
      questions[1].prompt = '¿Cómo estuvo tu energía?';
      expect((await nutri.put(`/questionnaire-templates/${v2.body.id}`, { name: 'Seguimiento Fit', questions })).status).toBe(200);
      expect((await nutri.post(`/questionnaire-templates/${v2.body.id}/publish`)).status).toBe(200);

      expect((await nutri.get(`/questionnaire-templates/${own.id}`)).body.status).toBe('retired');
      const overview = await trainer.get(`/clients/${ana.id}/questionnaire`);
      expect(overview.body.schedule).toMatchObject({ templateId: v2.body.id, templateVersion: 2 });
      // Lo ya contestado sigue con su versión.
      expect((await trainer.get(`/clients/${ana.id}/questionnaire/responses/${current.id}`)).body.templateVersion).toBe(1);
      expect((await nutri.get('/questionnaire-templates?archived=true')).body.map((t: Template) => t.id)).toContain(own.id);
    });
  });
});
