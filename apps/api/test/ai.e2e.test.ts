import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AI_PROVIDER } from '../src/modules/ai/ai-provider';
import { MemoryAiProvider } from '../src/modules/ai/memory.provider';
import { PrivacyService } from '../src/modules/privacy/privacy.service';
import { readZip } from '../src/common/zip/zip';
import { createTestApp, db, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization } from './helpers';

type Summary = { id: string; status: string; contentMd: string; edited: boolean; sources: string[]; createdByName: string | null; reviewedByName: string | null };

describe('IA de apoyo', () => {
  let app: INestApplication;
  let provider: MemoryAiProvider;
  let owner: Browser;
  let nutri: Browser;
  let assistant: Browser;
  let other: Browser;
  let clientId: string;
  let orgId: string;
  let docId: string;
  let summaryId: string;

  async function requests(status?: string): Promise<number> {
    const { rows } = await db(app).asSystem((tx) =>
      tx.execute<{ n: number }>(
        sql`SELECT count(*)::int AS n FROM ai_requests WHERE organization_id = ${orgId} ${status ? sql`AND status = ${status}` : sql``}`,
      ),
    );
    return rows[0]!.n;
  }

  beforeAll(async () => {
    app = await createTestApp();
    provider = app.get<MemoryAiProvider>(AI_PROVIDER);
    const slug = uniq('ia');
    owner = await newOrganization(app, slug);
    nutri = (await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`)).b;
    assistant = (await inviteAndAccept(app, owner, slug, 'assistant', `asist-${slug}@prueba.test`)).b;
    other = await newOrganization(app, uniq('ia-otra'));

    const c = await nutri.post('/clients', { firstName: 'Marisol', lastName: 'Quesada', sex: 'female', birthDate: '1990-04-12', email: `${uniq('cli')}@prueba.test` });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    clientId = c.body.id;
    const { rows } = await db(app).asSystem((tx) => tx.execute<{ organization_id: string }>(sql`SELECT organization_id FROM clients WHERE id = ${clientId}`));
    orgId = rows[0]!.organization_id;

    for (const [daysAgo, weight] of [
      [20, 80],
      [2, 78.4],
    ] as const) {
      const at = new Date(Date.now() - daysAgo * 86_400_000).toISOString();
      const m = await nutri.post(`/clients/${clientId}/measurements`, { measuredAt: at, values: { weight, height: 165 } });
      expect(m.status, JSON.stringify(m.body)).toBe(201);
    }

    const doc = await owner.post('/consent-documents', {
      kind: 'ai_processing',
      title: 'Apoyo con IA',
      bodyMd: 'Autorizo que mi equipo use apoyo de inteligencia artificial para resumir mi avance, sin mi nombre.',
      effectiveFrom: '2025-01-01',
    });
    expect(doc.status, JSON.stringify(doc.body)).toBe(201);
    docId = doc.body.id;
    expect((await owner.post(`/consent-documents/${docId}/publish`)).status).toBe(201);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('la asistente no tiene el permiso y la otra organización no ve al cliente', async () => {
    expect((await assistant.get(`/clients/${clientId}/ai/status`)).status).toBe(403);
    expect((await assistant.post(`/clients/${clientId}/ai/progress-summary`, { days: 30 })).status).toBe(403);
    expect((await other.get(`/clients/${clientId}/ai/status`)).status).toBe(404);
    expect((await other.post(`/clients/${clientId}/ai/progress-summary`, { days: 30 })).status).toBe(404);
  });

  it('la sesión dice que la IA está encendida', async () => {
    expect((await nutri.get('/auth/me')).body.features).toEqual({ ai: true });
  });

  it('sin consentimiento no sale nada y el intento queda registrado', async () => {
    const status = await nutri.get(`/clients/${clientId}/ai/status`);
    expect(status.status).toBe(200);
    expect(status.body).toEqual({ enabled: true, consent: false, usedThisMonth: 0, monthlyLimit: 50 });

    const res = await nutri.post(`/clients/${clientId}/ai/progress-summary`, { days: 30 });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toContain('consentimiento');
    expect(provider.requests).toHaveLength(0);
    expect(await requests('blocked_no_consent')).toBe(1);
    expect((await nutri.get(`/clients/${clientId}/ai/status`)).body.usedThisMonth).toBe(0);
  });

  it('con consentimiento crea un borrador sin el nombre ni las fechas del cliente', async () => {
    expect((await nutri.post(`/clients/${clientId}/consents`, { consentDocumentId: docId, granted: true, method: 'in_person' })).status).toBe(201);

    const res = await nutri.post(`/clients/${clientId}/ai/progress-summary`, { days: 30 });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const s = res.body as Summary;
    expect(s).toMatchObject({ status: 'draft', edited: false, sources: ['measurements', 'adherence', 'questionnaire'] });
    expect(s.contentMd).toContain('## Resumen');
    expect(s.createdByName).toBeTruthy();
    summaryId = s.id;

    expect(provider.requests).toHaveLength(1);
    const sent = provider.requests[0]!.user;
    expect(sent).not.toContain('Marisol');
    expect(sent).not.toContain('Quesada');
    expect(sent).not.toContain(clientId);
    expect(sent).not.toContain('prueba.test');
    expect(sent).not.toContain('1990');
    expect(sent).not.toMatch(/20\d\d-\d\d-\d\d/);
    expect(sent).toContain('"sexo":"mujer"');
    expect(sent).toContain('78.4');

    expect(await requests('ok')).toBe(1);
    const status = await nutri.get(`/clients/${clientId}/ai/status`);
    expect(status.body).toMatchObject({ consent: true, usedThisMonth: 1 });
  });

  it('el profesional corrige, revisa y descarta; nada se borra', async () => {
    const edited = await nutri.patch(`/clients/${clientId}/ai/summaries/${summaryId}`, { contentMd: '## Resumen\nBajó 1,6 kg en el mes.' });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect(edited.body).toMatchObject({ status: 'draft', edited: true });

    const reviewed = await owner.post(`/clients/${clientId}/ai/summaries/${summaryId}/review`);
    expect(reviewed.status).toBe(200);
    expect(reviewed.body.status).toBe('reviewed');
    expect(reviewed.body.reviewedByName).toBeTruthy();

    // Cambiar un borrador revisado lo devuelve a borrador.
    const again = await nutri.patch(`/clients/${clientId}/ai/summaries/${summaryId}`, { contentMd: '## Resumen\nBajó 1,6 kg en 30 días.' });
    expect(again.body).toMatchObject({ status: 'draft', reviewedByName: null });

    const discarded = await nutri.post(`/clients/${clientId}/ai/summaries/${summaryId}/discard`);
    expect(discarded.body.status).toBe('discarded');
    expect((await nutri.patch(`/clients/${clientId}/ai/summaries/${summaryId}`, { contentMd: 'x' })).status).toBe(409);

    expect((await nutri.get(`/clients/${clientId}/ai/summaries`)).body.items).toHaveLength(0);
    const all = await nutri.get(`/clients/${clientId}/ai/summaries?includeDiscarded=true`);
    expect(all.body.items.map((x: Summary) => x.id)).toEqual([summaryId]);

    expect((await other.get(`/clients/${clientId}/ai/summaries`)).status).toBe(404);
  });

  it('si la IA falla o se niega, no queda borrador pero el pedido cuenta', async () => {
    provider.next = 'error';
    const failed = await nutri.post(`/clients/${clientId}/ai/progress-summary`, { days: 60 });
    expect(failed.status).toBe(502);
    expect(failed.body.error.code).toBe('ai_failed');

    provider.next = 'refusal';
    const refused = await nutri.post(`/clients/${clientId}/ai/progress-summary`, { days: 60 });
    expect(refused.status).toBe(422);

    expect(await requests('error')).toBe(1);
    expect(await requests('refused')).toBe(1);
    expect((await nutri.get(`/clients/${clientId}/ai/summaries?includeDiscarded=true`)).body.items).toHaveLength(1);
    expect((await nutri.get(`/clients/${clientId}/ai/status`)).body.usedThisMonth).toBe(3);
  });

  it('el período tiene que ser de 30, 60 o 90 días', async () => {
    expect((await nutri.post(`/clients/${clientId}/ai/progress-summary`, { days: 45 })).status).toBe(400);
  });

  it('al llegar al límite del mes no se llama a la IA', async () => {
    await db(app).asSystem((tx) =>
      tx.execute(sql`UPDATE organization_usage SET ai_requests_month = 50, usage_month = date_trunc('month', now())::date WHERE organization_id = ${orgId}`),
    );
    const before = provider.requests.length;
    const res = await nutri.post(`/clients/${clientId}/ai/progress-summary`, { days: 30 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('plan_limit_reached');
    expect(provider.requests.length).toBe(before);
    expect(await requests('blocked_limit')).toBe(1);
  });

  it('la exportación del cliente lleva los borradores', async () => {
    const zip = readZip((await db(app).asSystem(() => app.get(PrivacyService).buildClientArchive(orgId, clientId, new Date()), { orgId })).body);
    const data = JSON.parse(zip.get('datos.json')!.toString('utf8'));
    expect(data.borradores_de_ia).toHaveLength(1);
    expect(data.borradores_de_ia[0]).toMatchObject({ tipo: 'progress_summary', estado: 'discarded' });
  });
});

describe('IA apagada (AI_PROVIDER=off)', () => {
  let app: INestApplication;
  const previous = process.env.AI_PROVIDER;

  beforeAll(async () => {
    process.env.AI_PROVIDER = 'off';
    app = await createTestApp();
  });

  afterAll(async () => {
    await app?.close();
    process.env.AI_PROVIDER = previous;
  });

  it('la sesión lo dice, para que la ficha no muestre la pestaña, y no se pide nada', async () => {
    const slug = uniq('ia-off');
    const owner = await newOrganization(app, slug);
    expect((await owner.get('/auth/me')).body.features).toEqual({ ai: false });
    const c = await owner.post('/clients', { firstName: 'Ana', lastName: 'Solís', email: `${uniq('cli')}@prueba.test` });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    expect((await owner.get(`/clients/${c.body.id}/ai/status`)).body.enabled).toBe(false);
  });
});
