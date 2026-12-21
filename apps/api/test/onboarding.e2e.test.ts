import type { INestApplication } from '@nestjs/common';
import type { ClientOnboarding, ClientOnboardingRow } from '@sn/shared';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization } from './helpers';
import { ownerUrl, TEST_DB } from './test-env';

const stateOf = (o: ClientOnboarding) => Object.fromEntries(o.steps.map((s) => [s.key, s.state]));

describe('Arranque del cliente (D144)', () => {
  let app: INestApplication;
  let pg: Client;
  let owner: Browser;
  let nutri: Browser;
  let nutriMembershipId: string;
  let assistant: Browser;
  let other: Browser;
  let clientId: string;

  beforeAll(async () => {
    app = await createTestApp();
    pg = new Client({ connectionString: ownerUrl(TEST_DB) });
    await pg.connect();
    const slug = uniq('arr');
    owner = await newOrganization(app, slug);
    const n = await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`);
    nutri = n.b;
    nutriMembershipId = n.membershipId;
    assistant = (await inviteAndAccept(app, owner, slug, 'assistant', `asist-${slug}@prueba.test`)).b;
    other = await newOrganization(app, uniq('arr-otra'));
    const c = await nutri.post('/clients', { firstName: 'Lucía', lastName: 'Mora', sex: 'female', birthDate: '1992-03-04', email: `lucia-${slug}@prueba.test` });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    clientId = c.body.id;
  });
  afterAll(async () => {
    await pg?.end();
    await app?.close();
  });

  it('un cliente nuevo tiene todo pendiente y empieza por el consentimiento', async () => {
    const res = await nutri.get(`/clients/${clientId}/onboarding`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const o = res.body as ClientOnboarding;
    expect(o).toMatchObject({ done: 0, next: 'consent', complete: false });
    expect(o.steps.every((s) => s.state === 'todo')).toBe(true);
    expect(o.steps.map((s) => s.key)).toContain('mealPlan');
  });

  it('cada paso se marca con los datos reales del cliente', async () => {
    for (const kind of ['data_processing', 'sensitive_data']) {
      const doc = await owner.post('/consent-documents', { kind, title: `Texto ${kind}`, bodyMd: 'Texto de consentimiento de prueba.', effectiveFrom: '2026-01-01' });
      expect(doc.status, JSON.stringify(doc.body)).toBe(201);
      expect((await owner.post(`/consent-documents/${doc.body.id}/publish`)).status).toBe(201);
      if (kind === 'data_processing') {
        const g = await nutri.post(`/clients/${clientId}/consents`, { consentDocumentId: doc.body.id, granted: true, method: 'in_person' });
        expect(g.status, JSON.stringify(g.body)).toBe(201);
      }
    }
    let o = (await nutri.get(`/clients/${clientId}/onboarding`)).body as ClientOnboarding;
    expect(stateOf(o).consent).toBe('doing');

    const docs = (await nutri.get('/consent-documents')).body as Array<{ id: string; kind: string }>;
    const sensitive = docs.find((d) => d.kind === 'sensitive_data')!;
    expect((await nutri.post(`/clients/${clientId}/consents`, { consentDocumentId: sensitive.id, granted: true, method: 'in_person' })).status).toBe(201);
    expect((await nutri.put(`/clients/${clientId}/intake`, { goals: ['fat_loss'] })).status).toBe(200);
    expect((await nutri.post(`/clients/${clientId}/consultations`, { consultationType: 'initial', occurredAt: '2026-12-01T15:00:00Z' })).status).toBe(201);
    expect((await nutri.post(`/clients/${clientId}/measurements`, { measuredAt: '2026-12-01T15:00:00Z', values: { weight: 70, height: 165 } })).status).toBe(201);
    expect((await nutri.post(`/clients/${clientId}/meal-plans`, {})).status).toBe(201);
    const { rows } = await pg.query(`SELECT organization_id FROM clients WHERE id = $1`, [clientId]);
    await pg.query(
      `INSERT INTO appointments (organization_id, client_id, membership_id, starts_at, ends_at, status)
       VALUES ($1, $2, $3, now() + interval '3 days', now() + interval '3 days 1 hour', 'requested')`,
      [rows[0].organization_id, clientId, nutriMembershipId],
    );

    o = (await nutri.get(`/clients/${clientId}/onboarding`)).body as ClientOnboarding;
    expect(stateOf(o)).toMatchObject({
      consent: 'done',
      intake: 'doing',
      consultation: 'done',
      measurements: 'done',
      mealPlan: 'doing',
      portal: 'todo',
      appointment: 'doing',
    });
    expect(o.next).toBe('intake');
    expect(o.done).toBe(3);
    expect(o.steps.find((s) => s.key === 'appointment')?.at).toBeTruthy();

    expect((await nutri.put(`/clients/${clientId}/intake`, { goals: ['fat_loss'], activityLevel: 'moderate' })).status).toBe(200);
    o = (await nutri.get(`/clients/${clientId}/onboarding`)).body as ClientOnboarding;
    expect(stateOf(o).intake).toBe('done');
    expect(o.next).toBe('mealPlan');
  });

  it('la lista trae el arranque de cada cliente con los mismos filtros', async () => {
    const res = await nutri.get('/onboarding/clients?status=current&limit=10');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const row = (res.body.items as ClientOnboardingRow[]).find((r) => r.client.id === clientId)!;
    expect(row.onboarding.next).toBe('mealPlan');
  });

  it('solo muestra los pasos que quien consulta puede ver, y nada de otra organización', async () => {
    const a = await assistant.get(`/clients/${clientId}/onboarding`);
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    const keys = (a.body as ClientOnboarding).steps.map((s) => s.key);
    expect(keys).not.toContain('intake');
    expect(keys).not.toContain('consultation');
    expect((await other.get(`/clients/${clientId}/onboarding`)).status).toBe(404);
  });
});
