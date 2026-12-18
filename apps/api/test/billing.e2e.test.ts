import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DispatchService } from '../src/modules/notifications/dispatch.service';
import { BillingService } from '../src/modules/platform/billing/billing.service';
import { browser, createTestApp, db, lastMailTo, uniq } from './app';
import { Browser, inviteAndAccept, login, newOrganization, PASSWORD } from './helpers';

interface Invoice {
  id: string;
  number: string;
  status: string;
  amount: number;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  planName: string;
  payments: { id: string; status: string; rejectionReason: string | null }[];
}

describe('Cobro de mensualidades', () => {
  let app: INestApplication;
  let billing: BillingService;
  let slug: string;
  let owner: Browser;
  let nutri: Browser;
  let orgId: string;
  let other: Browser;

  const run = <T>(q: ReturnType<typeof sql>) => db(app).asSystem(async (tx) => (await tx.execute(q)).rows as T[]);
  const orgState = async () =>
    (
      await run<{ org: string; sub: string; reason: string | null; plan: string; next: string | null }>(sql`
        SELECT o.status AS org, s.status AS sub, o.suspension_reason AS reason, p.code AS plan, np.code AS next
          FROM organizations o
          JOIN subscriptions s ON s.organization_id = o.id AND s.status IN ('trialing','active','past_due','suspended')
          JOIN plans p ON p.id = s.plan_id
          LEFT JOIN plans np ON np.id = s.next_plan_id
         WHERE o.id = ${orgId}`)
    )[0]!;
  const openInvoices = async (b: Browser): Promise<Invoice[]> => {
    const res = await b.get('/billing');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return (res.body.invoices as Invoice[]).filter((i) => i.status === 'open' || i.status === 'overdue');
  };
  const pay = async (b: Browser, invoice: Invoice) => {
    const res = await b.post(`/billing/invoices/${invoice.id}/payments`, {
      method: 'sinpe',
      reference: `REF-${invoice.number}`,
      paidOn: new Date().toISOString().slice(0, 10),
      amount: invoice.amount,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const payment = (res.body.invoices as Invoice[]).find((i) => i.id === invoice.id)!.payments.find((p) => p.status === 'reported')!;
    return payment.id;
  };

  beforeAll(async () => {
    app = await createTestApp();
    billing = app.get(BillingService);
    slug = uniq('cobro');
    owner = await newOrganization(app, slug);
    nutri = (await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`)).b;
    other = await newOrganization(app, uniq('cobro-otra'));
    orgId = (await owner.get('/auth/me')).body.organization.id;
  });
  afterAll(async () => {
    await app?.close();
  });

  it('en la prueba muestra los planes, sin facturas, y solo a quien maneja el cobro', async () => {
    const res = await owner.get('/billing');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      gateway: { name: 'manual', checkout: false },
      organizationStatus: 'trial',
      restricted: null,
      subscription: { status: 'trialing', planCode: 'trial' },
      invoices: [],
      instructions: { sinpePhone: '8888-0000', sinpeName: 'Plataforma de prueba', bankDetails: null },
    });
    expect(res.body.plans.map((p: { code: string }) => p.code)).toEqual(['solo', 'team', 'clinic']);
    // Con la IA encendida (AI_PROVIDER=memory en las pruebas), el plan anuncia sus resúmenes.
    expect(res.body.plans.every((p: { limits: { aiRequestsMonth: number | null } }) => p.limits.aiRequestsMonth != null)).toBe(true);
    expect((await nutri.get('/billing')).status).toBe(403);
  });

  it('elegir un plan emite la primera factura desde el fin de la prueba', async () => {
    expect((await owner.post('/billing/plan', { planCode: 'nada' })).status).toBe(400);
    // El equipo ya tiene dos cuentas: el plan de una no alcanza.
    const small = await owner.post('/billing/plan', { planCode: 'solo' });
    expect(small.status).toBe(409);
    expect(small.body.error.message).toContain('Independiente');

    const res = await owner.post('/billing/plan', { planCode: 'team' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const [inv] = res.body.invoices as Invoice[];
    const trialEnd = (await run<{ d: string }>(sql`SELECT (trial_ends_at AT TIME ZONE 'America/Costa_Rica')::date::text AS d FROM organizations WHERE id = ${orgId}`))[0]!.d;
    expect(inv).toMatchObject({ status: 'open', amount: 34900, planName: 'Equipo', periodStart: trialEnd, dueDate: trialEnd });
    expect(inv!.number).toMatch(/^SN-\d{4}-\d{6}$/);

    // Cambiar de idea antes de pagar anula la factura y emite otra con el mismo período.
    const again = await owner.post('/billing/plan', { planCode: 'clinic' });
    const invoices = again.body.invoices as Invoice[];
    expect(invoices.map((i) => i.status).sort()).toEqual(['open', 'void']);
    expect(invoices.find((i) => i.status === 'open')).toMatchObject({ planName: 'Clínica', amount: 69900, periodStart: trialEnd });
    expect((await orgState()).sub).toBe('trialing');
  });

  it('reportar un pago lo deja por confirmar y avisa al proveedor', async () => {
    const [inv] = await openInvoices(owner);
    const bad = await owner.post(`/billing/invoices/${inv!.id}/payments`, { method: 'card', reference: 'x', paidOn: 'ayer', amount: -1 });
    expect(bad.status).toBe(400);
    expect((await other.post(`/billing/invoices/${inv!.id}/payments`, { method: 'sinpe', reference: 'ABC123', paidOn: '2026-12-01', amount: 10 })).status).toBe(404);
    expect((await nutri.post(`/billing/invoices/${inv!.id}/payments`, { method: 'sinpe', reference: 'ABC123', paidOn: '2026-12-01', amount: 10 })).status).toBe(403);

    const paymentId = await pay(owner, inv!);
    expect(lastMailTo(app, 'cobros@plataforma.test').subject).toBe(`Pago reportado: ${inv!.number}`);
    const dup = await owner.post(`/billing/invoices/${inv!.id}/payments`, { method: 'sinpe', reference: 'OTRA', paidOn: '2026-12-01', amount: 10 });
    expect(dup.status).toBe(409);
    expect((await owner.post('/billing/plan', { planCode: 'team' })).status).toBe(409);
    expect((await billing.reportedPayments()).some((p) => p.id === paymentId)).toBe(true);

    // El proveedor lo rechaza: el dueño recibe el motivo y puede reportar otro.
    await billing.rejectPayment(paymentId, 'No encontramos la transferencia.');
    await expect(billing.rejectPayment(paymentId, 'otra vez')).rejects.toThrow();
    const notes = await owner.get('/notifications?limit=50');
    expect(notes.body.items.some((n: { title: string }) => n.title === 'No pudimos confirmar tu pago')).toBe(true);
    const after = (await openInvoices(owner))[0]!;
    expect(after.payments[0]).toMatchObject({ status: 'rejected', rejectionReason: 'No encontramos la transferencia.' });
  });

  it('confirmar el pago activa la suscripción con el plan de la factura', async () => {
    const [inv] = await openInvoices(owner);
    const paymentId = await pay(owner, inv!);
    expect(await billing.confirmPayment(paymentId)).toEqual({ invoicePaid: true });
    await expect(billing.confirmPayment(paymentId)).rejects.toThrow();

    expect(await orgState()).toMatchObject({ org: 'active', sub: 'active', plan: 'clinic', next: null });
    const res = await owner.get('/billing');
    expect(res.body.subscription).toMatchObject({ status: 'active', planCode: 'clinic', price: 69900 });
    expect(res.body.invoices.find((i: Invoice) => i.id === inv!.id).status).toBe('paid');
    const events = await run<{ t: string }>(sql`SELECT event_type AS t FROM subscription_events WHERE organization_id = ${orgId} ORDER BY occurred_at`);
    expect(events.map((e) => e.t)).toEqual(expect.arrayContaining(['payment_received', 'activated', 'plan_changed']));
  });

  it('con la suscripción al día, el cambio de plan queda para la renovación', async () => {
    const res = await owner.post('/billing/plan', { planCode: 'team' });
    expect(res.status).toBe(201);
    expect(res.body.subscription).toMatchObject({ planCode: 'clinic', nextPlanCode: 'team' });
    expect(await openInvoices(owner)).toHaveLength(0);
  });

  it('el ciclo emite la renovación, marca la vencida y suspende al pasar la gracia', async () => {
    await run(sql`UPDATE subscriptions SET current_period_end = now() + interval '2 days' WHERE organization_id = ${orgId} AND status = 'active'`);
    await billing.runCycle();
    await billing.runCycle(); // no repite la factura
    const renewal = await openInvoices(owner);
    expect(renewal).toHaveLength(1);
    expect(renewal[0]).toMatchObject({ status: 'open', planName: 'Equipo', amount: 34900 });

    // Vence: la organización queda morosa pero sigue entrando.
    await run(sql`UPDATE invoices SET due_date = current_date - 3 WHERE organization_id = ${orgId} AND id = ${renewal[0]!.id}`);
    await billing.runCycle();
    expect(await orgState()).toMatchObject({ org: 'past_due', sub: 'past_due' });
    expect((await nutri.get('/clients')).status).toBe(200);

    // Pasada la gracia se detiene el acceso: la dueña solo entra a pagar.
    await run(sql`UPDATE invoices SET due_date = current_date - 20 WHERE organization_id = ${orgId} AND id = ${renewal[0]!.id}`);
    await billing.runCycle();
    expect(await orgState()).toMatchObject({ org: 'suspended', sub: 'suspended', reason: 'non_payment' });
    const nb = browser(app, slug);
    expect((await nb.post('/auth/login', { email: `nutri-${slug}@prueba.test`, password: PASSWORD })).status).toBe(403);
    const ob = await login(app, slug, `${slug}@prueba.test`);
    const me = await ob.get('/auth/me');
    expect(me.body.organization.restricted).toBe('suspended');
    expect((await ob.get('/clients')).status).toBe(403);

    // El aviso de la suspensión sale aunque la organización esté detenida.
    await app.get(DispatchService).dispatchDue();
    const sent = await run<{ status: string }>(sql`
      SELECT status FROM notifications WHERE organization_id = ${orgId} AND dedupe_key LIKE ${`billing:suspended:${renewal[0]!.id}:%`}`);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((n) => n.status === 'sent')).toBe(true);

    // Pagar la devuelve a la normalidad con el plan nuevo.
    const [due] = await openInvoices(ob);
    expect(due!.status).toBe('overdue');
    await billing.confirmPayment(await pay(ob, due!));
    expect(await orgState()).toMatchObject({ org: 'active', sub: 'active', reason: null, plan: 'team', next: null });
    expect((await nutri.get('/clients')).status).toBe(200);
  });

  it('con la prueba vencida la dueña entra solo a elegir plan y pagar', async () => {
    const s = uniq('cobro-vencida');
    const b = await newOrganization(app, s);
    const id = (await b.get('/auth/me')).body.organization.id;
    await run(sql`UPDATE organizations SET trial_ends_at = now() - interval '1 day' WHERE id = ${id}`);
    await run(sql`UPDATE subscriptions SET trial_ends_at = now() - interval '1 day' WHERE organization_id = ${id}`);

    const fresh = await login(app, s, `${s}@prueba.test`);
    expect((await fresh.get('/auth/me')).body.organization.restricted).toBe('trial_expired');
    expect((await fresh.get('/clients')).status).toBe(403);
    const res = await fresh.post('/billing/plan', { planCode: 'solo' });
    expect(res.status).toBe(201);
    expect(res.body.restricted).toBe('trial_expired');
    const today = (await run<{ d: string }>(sql`SELECT (now() AT TIME ZONE 'America/Costa_Rica')::date::text AS d`))[0]!.d;
    const [inv] = res.body.invoices as Invoice[];
    expect(inv).toMatchObject({ status: 'open', periodStart: today, amount: 14900 });

    await billing.confirmPayment(await pay(fresh, inv!));
    expect((await fresh.get('/auth/me')).body.organization.restricted).toBeNull();
    expect((await fresh.get('/clients')).status).toBe(200);
  });

  it('el proveedor puede alargar la prueba', async () => {
    const s = uniq('cobro-extra');
    const b = await newOrganization(app, s);
    const before = (await b.get('/billing')).body.subscription.trialEndsAt as string;
    const r = await billing.extendTrial(s, 5);
    expect(new Date(r.trialEndsAt).getTime() - new Date(before).getTime()).toBeGreaterThan(4.9 * 86_400_000);
    expect((await b.get('/billing')).body.subscription.trialEndsAt).toBe(r.trialEndsAt);
  });
});
