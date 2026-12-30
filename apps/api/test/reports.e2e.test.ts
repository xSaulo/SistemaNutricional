import type { INestApplication } from '@nestjs/common';
import { addDaysIso, dateInZone, mondayOf } from '@sn/shared';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { browser, createTestApp, lastMailTo, tokenFromMail, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization, PASSWORD } from './helpers';
import { ownerUrl, TEST_DB } from './test-env';

const TZ = 'America/Costa_Rica';
const today = dateInZone(TZ);
const from = addDaysIso(today, -29);
/** Mediodía de Costa Rica de un día, hace n días. */
const noon = (daysAgo: number) => `${addDaysIso(today, -daysAgo)}T18:00:00Z`;

type Question = { id: string; key: string; questionType: string };

async function portalFor(app: INestApplication, inviter: Browser, slug: string, firstName: string): Promise<{ id: string; portal: Browser }> {
  const email = `${uniq('cli')}@prueba.test`;
  const c = await inviter.post('/clients', { firstName, lastName: 'Avance', email });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  expect((await inviter.post(`/clients/${c.body.id}/portal-invitation`)).status).toBe(204);
  const portal = browser(app, slug);
  const token = tokenFromMail(lastMailTo(app, email).text);
  expect((await portal.post('/auth/accept-invitation', { token, password: PASSWORD })).status).toBe(200);
  return { id: c.body.id, portal };
}

describe('Reportes de avance', () => {
  let app: INestApplication;
  let pg: Client;
  let slug: string;
  let nutri: Browser;
  let assistant: Browser;
  let other: Browser;
  let ana: { id: string; portal: Browser };
  let beto: { id: string; portal: Browser };

  /** Manda el cuestionario de esta semana y el cliente lo contesta con esa energía. */
  const weekly = async (energy: number) => {
    const sent = await nutri.post(`/clients/${ana.id}/questionnaire/send-now`);
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    const answers = (sent.body.questions as Question[]).map((q) => ({
      questionId: q.id,
      value: q.key === 'energy' ? energy : q.questionType === 'scale' ? 7 : q.questionType === 'yes_no' ? true : q.questionType === 'single_choice' ? 'Bien' : 'Todo bien',
    }));
    const res = await ana.portal.put(`/portal/questionnaire/responses/${sent.body.id}`, { answers });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return sent.body.id as string;
  };

  beforeAll(async () => {
    app = await createTestApp();
    pg = new Client({ connectionString: ownerUrl(TEST_DB) });
    await pg.connect();
    slug = uniq('rep');
    const owner = await newOrganization(app, slug);
    nutri = (await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`)).b;
    assistant = (await inviteAndAccept(app, owner, slug, 'assistant', `asist-${slug}@prueba.test`)).b;
    other = await newOrganization(app, uniq('rep-otra'));
    ana = await portalFor(app, nutri, slug, 'Ana');
    beto = await portalFor(app, nutri, slug, 'Beto');

    // Mediciones: una antes del rango y dos dentro.
    for (const [daysAgo, values] of [
      [60, { weight: 80, height: 165 }],
      [20, { weight: 78, waist: 90, hip: 100 }],
      [2, { weight: 76.5, waist: 88, hip: 99 }],
    ] as const) {
      const res = await nutri.post(`/clients/${ana.id}/measurements`, { measuredAt: noon(daysAgo), values });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
    }

    // Cumplimiento de tres días ya cerrados.
    const { rows } = await pg.query(`SELECT organization_id FROM clients WHERE id = $1`, [ana.id]);
    const org = rows[0].organization_id;
    for (const [daysAgo, score, workouts] of [
      [3, 100, 1],
      [5, 50, 0],
      [10, 0, 1],
    ] as const) {
      await pg.query(
        `INSERT INTO daily_adherence (organization_id, client_id, day, meals_planned, meals_done, workouts_planned, workouts_done, score_pct, score_formula)
         VALUES ($1, $2, $3, 4, $4, 1, $5, $6, 'adherence-v1')`,
        [org, ana.id, addDaysIso(today, -daysAgo), Math.round((score / 100) * 4), workouts, score],
      );
    }

    // Cuestionario: un horario y dos semanas contestadas (la primera se corre a la semana pasada).
    const templates = await nutri.get('/questionnaire-templates');
    const platform = templates.body.find((t: { isPlatform: boolean }) => t.isPlatform);
    const saved = await nutri.put(`/clients/${ana.id}/questionnaire/schedule`, { templateId: platform.id, dayOfWeek: 1, sendTime: '08:00' });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const first = await weekly(5);
    await pg.query(`UPDATE questionnaire_responses SET period_start = period_start - 7 WHERE id = $1`, [first]);
    await pg.query(`UPDATE questionnaire_answers SET period_start = period_start - 7 WHERE response_id = $1`, [first]);
    await weekly(8);
  });

  afterAll(async () => {
    await pg?.end();
    await app?.close();
  });

  describe('reporte de un cliente', () => {
    it('compara las mediciones del inicio y el final del rango', async () => {
      const res = await nutri.get(`/clients/${ana.id}/progress-report?from=${from}&to=${today}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.client).toEqual({ id: ana.id, firstName: 'Ana', lastName: 'Avance' });
      const m = res.body.measurements;
      expect(m.sessions).toBe(2);
      const weight = m.metrics.find((x: { code: string }) => x.code === 'weight');
      // Inicio: la medición de antes del rango; final: la última del rango.
      expect(weight).toMatchObject({ unit: 'kg', start: { value: 80 }, end: { value: 76.5 }, change: -3.5 });
      const waist = m.metrics.find((x: { code: string }) => x.code === 'waist');
      expect(waist).toMatchObject({ start: { value: 90 }, end: { value: 88 }, change: -2 });
      expect(m.metrics.map((x: { code: string }) => x.code)).toEqual(expect.arrayContaining(['weight', 'bmi', 'waist', 'hip', 'waist_hip_ratio']));
      expect(m.metrics.find((x: { code: string }) => x.code === 'muscle_mass_kg')).toBeUndefined();
      expect(m.series.find((s: { code: string }) => s.code === 'weight').points.map((p: { value: number }) => p.value)).toEqual([78, 76.5]);
    });

    it('agrupa el cumplimiento por semana y promedia el cuestionario', async () => {
      const res = await nutri.get(`/clients/${ana.id}/progress-report?from=${from}&to=${today}`);
      const a = res.body.adherence;
      expect(a).toMatchObject({ averagePct: 50, daysCounted: 3, formula: 'adherence-v1' });
      expect(a.totals).toMatchObject({ daysCounted: 3, averagePct: 50, workoutsPlanned: 3, workoutsDone: 2, mealsPlanned: 12, mealsDone: 6 });
      expect(a.weeks[0].weekStart).toBe(mondayOf(from));
      expect(a.weeks.reduce((s: number, w: { daysCounted: number }) => s + w.daysCounted, 0)).toBe(3);

      const q = res.body.questionnaire;
      expect(q).toMatchObject({ submitted: 2, total: 2 });
      expect(q.weeks).toHaveLength(2);
      const energy = q.questions.find((x: { key: string }) => x.key === 'energy');
      expect(energy).toMatchObject({ questionType: 'scale', first: 5, last: 8, average: 6.5 });
      // Las de texto no salen.
      expect(q.questions.find((x: { key: string }) => x.key === 'comments')).toBeUndefined();
    });

    it('cada parte sale según los permisos; otra organización y rangos largos no', async () => {
      const a = await assistant.get(`/clients/${ana.id}/progress-report?from=${from}&to=${today}`);
      expect(a.status, JSON.stringify(a.body)).toBe(200);
      expect(a.body).toMatchObject({ measurements: null, adherence: null, questionnaire: null });
      expect((await other.get(`/clients/${ana.id}/progress-report?from=${from}&to=${today}`)).status).toBe(404);
      // Sin fechas: los últimos días hasta hoy.
      const def = await nutri.get(`/clients/${ana.id}/progress-report?days=30`);
      expect(def.body).toMatchObject({ from, to: today, today });
      expect((await nutri.get(`/clients/${ana.id}/progress-report?from=${from}`)).status).toBe(400);
      const long = await nutri.get(`/clients/${ana.id}/progress-report?from=${addDaysIso(today, -400)}&to=${today}`);
      expect(long.status).toBe(400);
      expect((await ana.portal.get(`/clients/${ana.id}/progress-report?from=${from}&to=${today}`)).status).toBe(403);
    });

    it('el cliente ve su propio avance en el portal', async () => {
      const res = await ana.portal.get(`/portal/progress-report?from=${from}&to=${today}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.client.id).toBe(ana.id);
      expect(res.body.measurements.metrics.find((x: { code: string }) => x.code === 'weight').change).toBe(-3.5);
      expect(res.body.adherence.averagePct).toBe(50);
      const beto2 = await beto.portal.get(`/portal/progress-report?from=${from}&to=${today}`);
      expect(beto2.body).toMatchObject({ client: { id: beto.id }, measurements: { metrics: [], sessions: 0 }, adherence: { averagePct: null }, questionnaire: { total: 0 } });
      expect((await nutri.get(`/portal/progress-report?from=${from}&to=${today}`)).status).toBe(403);
    });
  });

  describe('resumen de clientes', () => {
    it('muestra cumplimiento, peso y cuestionario de cada cliente de la página', async () => {
      const res = await nutri.get('/reports/clients?days=30');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body).toMatchObject({ days: 30, to: addDaysIso(today, -1), sections: { adherence: true, measurements: true, questionnaire: true } });
      const row = (name: string) => res.body.items.find((r: { client: { firstName: string } }) => r.client.firstName === name);
      expect(row('Ana')).toMatchObject({
        adherence: { averagePct: 50, daysRecorded: 3, workoutsPlanned: 3, workoutsDone: 2 },
        measurements: { weight: { value: 76.5 }, weightChange: -3.5 },
        questionnaire: { status: 'submitted', toReview: true },
      });
      expect(new Date(row('Ana').measurements.lastMeasuredAt).toISOString()).toBe(new Date(noon(2)).toISOString());
      expect(row('Beto')).toMatchObject({
        adherence: { averagePct: null, daysRecorded: 0 },
        measurements: { lastMeasuredAt: null, weight: null, weightChange: null },
        questionnaire: null,
      });

      // En 7 días solo cuentan los dos días más recientes.
      const week = await nutri.get('/reports/clients?days=7');
      expect(week.body.items.find((r: { client: { firstName: string } }) => r.client.firstName === 'Ana').adherence).toMatchObject({ averagePct: 75, daysRecorded: 2 });
    });

    it('pagina, filtra y respeta los permisos', async () => {
      const first = await nutri.get('/reports/clients?limit=1');
      expect(first.body.items).toHaveLength(1);
      expect(first.body.nextCursor).toBeTruthy();
      const second = await nutri.get(`/reports/clients?limit=1&cursor=${encodeURIComponent(first.body.nextCursor)}`);
      expect(second.body.items[0].client.id).not.toBe(first.body.items[0].client.id);
      expect((await nutri.get('/reports/clients?q=beto')).body.items.map((r: { client: { firstName: string } }) => r.client.firstName)).toEqual(['Beto']);
      expect((await nutri.get('/reports/clients?days=12')).status).toBe(400);

      const asis = await assistant.get('/reports/clients');
      expect(asis.status).toBe(200);
      expect(asis.body.sections).toEqual({ adherence: false, measurements: false, questionnaire: false });
      expect(asis.body.items[0]).toMatchObject({ adherence: null, measurements: null, questionnaire: null });
      expect((await other.get('/reports/clients')).body.items).toEqual([]);
      expect((await ana.portal.get('/reports/clients')).status).toBe(403);
    });
  });
  describe('cifras del Inicio', () => {
    it('cuentan todos los clientes y los cuestionarios igual que la lista por revisar', async () => {
      const res = await nutri.get('/reports/overview');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const reviews = await nutri.get('/questionnaire-reviews?limit=50');
      // Ana tiene dos semanas contestadas sin revisar: cuentan las dos, no solo la última.
      expect(reviews.body.items).toHaveLength(2);
      expect(res.body).toMatchObject({
        to: addDaysIso(today, -1),
        clientsInCare: { count: 2, more: false },
        adherence: { averagePct: 75, clients: 1 },
        questionnairesToReview: { count: 2, more: false },
      });

      const asis = await assistant.get('/reports/overview');
      expect(asis.body).toMatchObject({ clientsInCare: { count: 2 }, adherence: null, questionnairesToReview: null });
      expect((await other.get('/reports/overview')).body).toMatchObject({ clientsInCare: { count: 0 }, questionnairesToReview: { count: 0 } });
      expect((await ana.portal.get('/reports/overview')).status).toBe(403);
    });

    it('dejan fuera a los dados de alta y archivados', async () => {
      const { rows } = await pg.query(`SELECT status FROM clients WHERE id = $1`, [beto.id]);
      await pg.query(`UPDATE clients SET status = 'discharged' WHERE id = $1`, [beto.id]);
      await pg.query(`UPDATE clients SET status = 'archived' WHERE id = $1`, [ana.id]);
      try {
        const res = await nutri.get('/reports/overview');
        expect(res.body).toMatchObject({ clientsInCare: { count: 0 }, adherence: { averagePct: null, clients: 0 }, questionnairesToReview: { count: 0 } });
        expect((await nutri.get('/questionnaire-reviews')).body.items).toHaveLength(0);
      } finally {
        await pg.query(`UPDATE clients SET status = $2 WHERE id = $1`, [beto.id, rows[0].status]);
        await pg.query(`UPDATE clients SET status = 'active' WHERE id = $1`, [ana.id]);
      }
    });
  });
});
