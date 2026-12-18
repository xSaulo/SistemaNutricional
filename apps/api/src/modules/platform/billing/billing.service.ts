import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import {
  BILLING_RULES,
  BillingInvoice,
  BillingOverview,
  BillingPayment,
  BillingPlan,
  ERROR_CODES,
  formatLongDate,
  formatMoney,
  InvoiceStatus,
  organizationAccess,
  OrganizationStatus,
  PaymentMethod,
  PaymentStatus,
  ReportPaymentInput,
  SubscriptionStatus,
} from '@sn/shared';
import type { Actor } from '../../../common/context/request-context';
import { ApiError } from '../../../common/http/api-error';
import { ENV, Env } from '../../../config/env';
import { DatabaseService, Tx } from '../../../database/database.service';
import { IamService } from '../../iam/iam.service';
import { layout } from '../../mail/templates';
import { MailService } from '../../mail/mail.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { BILLING_NOTICE_PREFIX } from './billing-notices';
import { PAYMENT_GATEWAY, PaymentGateway } from './payment-gateway';

/** Dirección de «Plan y pagos» dentro de la app. */
export const BILLING_URL = '/app/configuracion/plan';
/** Estados de una suscripción vigente (la que cuenta para el índice único). */
const CURRENT_SUB = ['trialing', 'active', 'past_due', 'suspended'];
/** Cuántas filas toma cada paso del ciclo por vuelta. */
const CYCLE_BATCH = 200;

type PlanRow = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  price: string;
  currency: string;
  limits: Record<string, number | undefined>;
};

type SubRow = {
  id: string;
  organizationId: string;
  planId: string;
  nextPlanId: string | null;
  status: SubscriptionStatus;
};

type InvoiceRow = {
  id: string;
  organizationId: string;
  subscriptionId: string;
  planId: string;
  number: string;
  amount: string;
  currency: string;
  status: InvoiceStatus;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
};

/** Pago por revisar, para la herramienta del proveedor. */
export interface ReportedPayment {
  id: string;
  organizationSlug: string;
  organizationName: string;
  invoiceNumber: string;
  invoiceAmount: number;
  amount: number;
  currency: string;
  method: PaymentMethod;
  reference: string;
  paidOn: string;
  createdAt: string;
}

export interface CycleResult {
  trialNotices: number;
  invoicesIssued: number;
  overdue: number;
  suspended: number;
}

const planDto = (p: PlanRow, aiEnabled: boolean): BillingPlan => ({
  code: p.code,
  name: p.name,
  description: p.description,
  price: Number(p.price),
  currency: p.currency,
  limits: {
    maxProfessionals: p.limits.max_professionals ?? null,
    maxActiveClients: p.limits.max_active_clients ?? null,
    storageMb: p.limits.storage_mb ?? null,
    // Con la IA apagada en la instalación, el plan no anuncia resúmenes que no se pueden pedir.
    aiRequestsMonth: aiEnabled ? (p.limits.ai_requests_month ?? null) : null,
  },
});

/**
 * Cobro de la mensualidad de cada organización (D129 a D134). La factura lleva
 * el plan que cobra; la suscripción toma ese plan, su precio y su período solo
 * cuando la factura queda pagada. Las tablas de cobro las escribe el rol
 * sn_system: por eso casi todo corre en una transacción de sistema con la
 * organización fijada. La única escritura del dueño con su propio rol es
 * reportar un pago.
 */
@Injectable()
export class BillingService {
  private readonly logger = new Logger('Cobro');

  constructor(
    private readonly db: DatabaseService,
    private readonly iam: IamService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    @Inject(ENV) private readonly env: Env,
  ) {}

  get enabled(): boolean {
    return this.env.DEPLOYMENT_MODE === 'saas';
  }

  private assertEnabled(): void {
    // Una instalación comprada de contado no paga mensualidad.
    if (!this.enabled) throw ApiError.notFound();
  }

  // ---------------------------------------------------------------------------
  // Pantalla «Plan y pagos»
  // ---------------------------------------------------------------------------

  async overview(actor: Actor): Promise<BillingOverview> {
    this.assertEnabled();
    // sn_app lee las tablas de cobro de su organización: basta la transacción de la petición.
    return this.buildOverview(this.db.tx(), actor.orgId);
  }

  private async buildOverview(tx: Tx, orgId: string): Promise<BillingOverview> {
    const org = (
      await tx.execute<{ status: OrganizationStatus; trialEndsAt: Date | null; suspensionReason: string | null }>(sql`
        SELECT status, trial_ends_at AS "trialEndsAt", suspension_reason AS "suspensionReason"
          FROM organizations WHERE id = ${orgId}`)
    ).rows[0];
    if (!org) throw ApiError.notFound();

    const sub = (
      await tx.execute<{
        status: SubscriptionStatus;
        planCode: string;
        planName: string;
        price: string;
        currency: string;
        trialEndsAt: Date | null;
        currentPeriodEnd: Date | null;
        nextPlanCode: string | null;
      }>(sql`
        SELECT s.status, p.code AS "planCode", p.name AS "planName", s.price, s.currency,
               s.trial_ends_at AS "trialEndsAt", s.current_period_end AS "currentPeriodEnd", np.code AS "nextPlanCode"
          FROM subscriptions s
          JOIN plans p ON p.id = s.plan_id
          LEFT JOIN plans np ON np.id = s.next_plan_id
         WHERE s.organization_id = ${orgId} AND s.status IN ('trialing','active','past_due','suspended')
         LIMIT 1`)
    ).rows[0];

    const plans = await this.publicPlans(tx);

    const invoiceRows = (
      await tx.execute<{
        id: string;
        number: string;
        planName: string;
        periodStart: string;
        periodEnd: string;
        amount: string;
        currency: string;
        status: InvoiceStatus;
        dueDate: string;
        paidAt: Date | null;
      }>(sql`
        SELECT i.id, i.number, p.name AS "planName", i.period_start::text AS "periodStart", i.period_end::text AS "periodEnd",
               i.amount, i.currency, i.status, i.due_date::text AS "dueDate", i.paid_at AS "paidAt"
          FROM invoices i
          JOIN plans p ON p.id = i.plan_id
         WHERE i.organization_id = ${orgId}
         ORDER BY i.period_start DESC, i.id DESC
         LIMIT ${BILLING_RULES.invoicesShown}`)
    ).rows;

    // Pagos de esas facturas en una sola consulta.
    const byInvoice = new Map<string, BillingPayment[]>();
    if (invoiceRows.length) {
      const ids = invoiceRows.map((r) => r.id);
      const paymentRows = (
        await tx.execute<{
          id: string;
          invoiceId: string;
          method: PaymentMethod;
          reference: string;
          paidOn: string;
          amount: string;
          currency: string;
          status: PaymentStatus;
          rejectionReason: string | null;
          createdAt: Date;
        }>(sql`
          SELECT id, invoice_id AS "invoiceId", method, reference, paid_on::text AS "paidOn", amount, currency, status,
                 rejection_reason AS "rejectionReason", created_at AS "createdAt"
            FROM payments
           WHERE organization_id = ${orgId} AND invoice_id IN (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})
           ORDER BY created_at`)
      ).rows;
      for (const p of paymentRows) {
        const list = byInvoice.get(p.invoiceId) ?? [];
        list.push({
          id: p.id,
          method: p.method,
          reference: p.reference,
          paidOn: p.paidOn,
          amount: Number(p.amount),
          currency: p.currency,
          status: p.status,
          rejectionReason: p.rejectionReason,
          createdAt: new Date(p.createdAt).toISOString(),
        });
        byInvoice.set(p.invoiceId, list);
      }
    }

    const invoices: BillingInvoice[] = invoiceRows.map((r) => ({
      id: r.id,
      number: r.number,
      planName: r.planName,
      periodStart: r.periodStart,
      periodEnd: r.periodEnd,
      amount: Number(r.amount),
      currency: r.currency,
      status: r.status,
      dueDate: r.dueDate,
      paidAt: r.paidAt ? new Date(r.paidAt).toISOString() : null,
      payments: byInvoice.get(r.id) ?? [],
    }));

    const state = organizationAccess(org.status, org.trialEndsAt);
    const instructions =
      this.env.BILLING_SINPE_PHONE || this.env.BILLING_SINPE_NAME || this.env.BILLING_BANK_DETAILS
        ? {
            sinpePhone: this.env.BILLING_SINPE_PHONE ?? null,
            sinpeName: this.env.BILLING_SINPE_NAME ?? null,
            bankDetails: this.env.BILLING_BANK_DETAILS ?? null,
          }
        : null;

    return {
      gateway: { name: this.gateway.name, checkout: this.gateway.checkout },
      organizationStatus: org.status,
      restricted: state === 'ok' ? null : state,
      subscription: sub
        ? {
            status: sub.status,
            planCode: sub.planCode,
            planName: sub.planName,
            price: Number(sub.price),
            currency: sub.currency,
            trialEndsAt: sub.trialEndsAt ? new Date(sub.trialEndsAt).toISOString() : null,
            currentPeriodEnd: sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd).toISOString() : null,
            nextPlanCode: sub.nextPlanCode,
          }
        : null,
      plans: plans.map((p) => planDto(p, this.env.AI_PROVIDER !== 'off')),
      invoices,
      instructions,
    };
  }

  private async publicPlans(tx: Tx): Promise<PlanRow[]> {
    return (
      await tx.execute<PlanRow>(sql`
        SELECT id, code, name, description, price_monthly AS price, currency, limits
          FROM plans
         WHERE is_public AND is_active AND code <> 'trial'
         ORDER BY price_monthly, code`)
    ).rows;
  }

  // ---------------------------------------------------------------------------
  // Elegir o cambiar el plan
  // ---------------------------------------------------------------------------

  /**
   * Elegir un plan. En la prueba, con la prueba vencida, morosa o suspendida
   * se emite la factura del plan elegido (anula la que no tenga pagos). Con la
   * suscripción al día, el cambio queda para la próxima renovación (D131).
   */
  async choosePlan(actor: Actor, planCode: string): Promise<BillingOverview> {
    this.assertEnabled();
    const ctx = { orgId: actor.orgId, userId: actor.userId };
    return this.db.asSystem(async (tx) => {
      const plan = (await this.publicPlans(tx)).find((p) => p.code === planCode);
      if (!plan) throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Ese plan no está disponible.');

      const sub = await this.lockCurrentSubscription(tx, actor.orgId);
      if (!sub) throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'La organización no tiene una suscripción vigente. Escribí a soporte.');

      await this.assertFitsPlan(tx, actor.orgId, plan);

      const pending = (
        await tx.execute<{ n: number }>(sql`
          SELECT count(*)::int AS n FROM payments
           WHERE organization_id = ${actor.orgId} AND status = 'reported'
             AND invoice_id IN (SELECT id FROM invoices WHERE organization_id = ${actor.orgId} AND subscription_id = ${sub.id})`)
      ).rows[0]!.n;
      if (pending) {
        throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Hay un pago por confirmar. Cuando lo confirmemos vas a poder cambiar de plan.');
      }

      if (sub.status === 'active') {
        const next = plan.id === sub.planId ? null : plan.id;
        if (next === sub.nextPlanId) return this.buildOverview(tx, actor.orgId);
        await tx.execute(sql`UPDATE subscriptions SET next_plan_id = ${next}, updated_at = now()
                              WHERE organization_id = ${actor.orgId} AND id = ${sub.id}`);
        // Si la factura de la renovación ya salió y no tiene pagos, se emite otra con el plan nuevo.
        const voided = await this.voidUnpaid(tx, actor.orgId, sub.id);
        for (const v of voided) {
          await this.issueInvoice(tx, { orgId: actor.orgId, subscriptionId: sub.id, plan: next ? plan : await this.planById(tx, sub.planId), periodStart: v.periodStart, dueDate: v.dueDate });
        }
        await this.recordEvent(tx, actor.orgId, sub.id, 'plan_changed', actor.userId, {
          to: plan.code,
          scheduled: true,
        });
        return this.buildOverview(tx, actor.orgId);
      }

      // Prueba (vigente o vencida), morosa o suspendida: la factura nueva conserva
      // el período y el vencimiento de la que reemplaza, para no correr el plazo.
      const voided = await this.voidUnpaid(tx, actor.orgId, sub.id);
      const oldest = voided.sort((a, b) => a.periodStart.localeCompare(b.periodStart))[0];
      const start = oldest
        ? { periodStart: oldest.periodStart, dueDate: oldest.dueDate }
        : (
            await tx.execute<{ periodStart: string }>(sql`
              SELECT GREATEST(COALESCE((s.trial_ends_at AT TIME ZONE o.timezone)::date, (now() AT TIME ZONE o.timezone)::date),
                              (now() AT TIME ZONE o.timezone)::date)::text AS "periodStart"
                FROM subscriptions s JOIN organizations o ON o.id = s.organization_id
               WHERE s.organization_id = ${actor.orgId} AND s.id = ${sub.id}`)
          ).rows.map((r) => ({ periodStart: r.periodStart, dueDate: r.periodStart }))[0]!;
      await this.issueInvoice(tx, { orgId: actor.orgId, subscriptionId: sub.id, plan, ...start });
      if (sub.nextPlanId) {
        await tx.execute(sql`UPDATE subscriptions SET next_plan_id = NULL, updated_at = now() WHERE organization_id = ${actor.orgId} AND id = ${sub.id}`);
      }
      await this.recordEvent(tx, actor.orgId, sub.id, 'plan_changed', actor.userId, { to: plan.code, scheduled: false });
      return this.buildOverview(tx, actor.orgId);
    }, ctx);
  }

  private async lockCurrentSubscription(tx: Tx, orgId: string): Promise<SubRow | null> {
    const row = (
      await tx.execute<SubRow>(sql`
        SELECT id, organization_id AS "organizationId", plan_id AS "planId", next_plan_id AS "nextPlanId", status
          FROM subscriptions
         WHERE organization_id = ${orgId} AND status IN ('trialing','active','past_due','suspended')
         LIMIT 1
         FOR UPDATE`)
    ).rows[0];
    return row ?? null;
  }

  private async planById(tx: Tx, planId: string): Promise<PlanRow> {
    const row = (
      await tx.execute<PlanRow>(sql`
        SELECT id, code, name, description, price_monthly AS price, currency, limits FROM plans WHERE id = ${planId}`)
    ).rows[0];
    if (!row) throw new Error(`Falta el plan ${planId}.`);
    return row;
  }

  /** El plan nuevo tiene que alcanzar para lo que la organización ya usa. */
  private async assertFitsPlan(tx: Tx, orgId: string, plan: PlanRow): Promise<void> {
    const usage = (
      await tx.execute<{ professionals: number; activeClients: number }>(sql`
        SELECT professionals, active_clients AS "activeClients" FROM organization_usage WHERE organization_id = ${orgId}`)
    ).rows[0];
    if (!usage) return;
    const maxPros = plan.limits.max_professionals;
    const maxClients = plan.limits.max_active_clients;
    if (maxPros != null && usage.professionals > maxPros) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        ERROR_CODES.CONFLICT,
        `El plan ${plan.name} permite ${maxPros} ${maxPros === 1 ? 'profesional' : 'profesionales'} y el equipo tiene ${usage.professionals}. Elegí un plan más grande o desactivá cuentas primero.`,
      );
    }
    if (maxClients != null && usage.activeClients > maxClients) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        ERROR_CODES.CONFLICT,
        `El plan ${plan.name} permite ${maxClients} clientes activos y hay ${usage.activeClients}. Elegí un plan más grande o archivá clientes primero.`,
      );
    }
  }

  /** Anula las facturas abiertas o vencidas que no tienen pagos confirmados ni por confirmar. */
  private async voidUnpaid(tx: Tx, orgId: string, subscriptionId: string): Promise<{ periodStart: string; dueDate: string }[]> {
    return (
      await tx.execute<{ periodStart: string; dueDate: string }>(sql`
        UPDATE invoices i SET status = 'void', voided_at = now()
         WHERE i.organization_id = ${orgId} AND i.subscription_id = ${subscriptionId}
           AND i.status IN ('open','overdue')
           AND NOT EXISTS (SELECT 1 FROM payments p
                            WHERE p.organization_id = i.organization_id AND p.invoice_id = i.id AND p.status <> 'rejected')
        RETURNING i.period_start::text AS "periodStart", i.due_date::text AS "dueDate"`)
    ).rows;
  }

  /** Emite una factura de un mes desde periodStart (fechas en la zona de la organización). */
  private async issueInvoice(
    tx: Tx,
    input: { orgId: string; subscriptionId: string; plan: PlanRow; periodStart: string; dueDate: string },
  ): Promise<InvoiceRow> {
    const row = (
      await tx.execute<InvoiceRow>(sql`
        INSERT INTO invoices (organization_id, subscription_id, plan_id, number, period_start, period_end, amount, currency, status, due_date)
        SELECT ${input.orgId}, ${input.subscriptionId}, ${input.plan.id},
               'SN-' || to_char(now() AT TIME ZONE o.timezone, 'YYYY') || '-' || lpad(nextval('invoice_number_seq')::text, 6, '0'),
               ${input.periodStart}::date, (${input.periodStart}::date + interval '1 month' - interval '1 day')::date,
               ${input.plan.price}, ${input.plan.currency},
               CASE WHEN ${input.dueDate}::date < (now() AT TIME ZONE o.timezone)::date THEN 'overdue' ELSE 'open' END,
               ${input.dueDate}::date
          FROM organizations o WHERE o.id = ${input.orgId}
        RETURNING id, organization_id AS "organizationId", subscription_id AS "subscriptionId", plan_id AS "planId", number,
                  amount, currency, status, period_start::text AS "periodStart", period_end::text AS "periodEnd", due_date::text AS "dueDate"`)
    ).rows[0];
    if (!row) throw new Error('No se pudo emitir la factura.');
    return row;
  }

  private async recordEvent(
    tx: Tx,
    orgId: string,
    subscriptionId: string,
    type: 'trial_extended' | 'activated' | 'payment_received' | 'past_due' | 'suspended' | 'reactivated' | 'plan_changed',
    actorUserId: string | null,
    details: Record<string, unknown>,
  ): Promise<void> {
    await tx.execute(sql`
      INSERT INTO subscription_events (organization_id, subscription_id, event_type, actor_user_id, details)
      VALUES (${orgId}, ${subscriptionId}, ${type}, ${actorUserId}, ${JSON.stringify(details)}::jsonb)`);
  }

  // ---------------------------------------------------------------------------
  // Pagos
  // ---------------------------------------------------------------------------

  /**
   * El dueño reporta que pagó una factura (SINPE Móvil o transferencia). Queda
   * por confirmar: la factura no cambia hasta que el proveedor lo confirme.
   * Corre en la transacción de la petición (sn_app solo puede insertar las
   * columnas del reporte).
   */
  async reportPayment(actor: Actor, invoiceId: string, input: ReportPaymentInput): Promise<BillingOverview> {
    this.assertEnabled();
    const tx = this.db.tx();
    const invoice = (
      await tx.execute<{ id: string; number: string; status: InvoiceStatus; currency: string; amount: string }>(sql`
        SELECT id, number, status, currency, amount FROM invoices WHERE organization_id = ${actor.orgId} AND id = ${invoiceId}`)
    ).rows[0];
    if (!invoice) throw ApiError.notFound('No encontramos esa factura.');
    if (invoice.status !== 'open' && invoice.status !== 'overdue') {
      throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Esa factura ya no está por pagar.');
    }
    const [pending] = (
      await tx.execute<{ id: string }>(sql`
        SELECT id FROM payments WHERE organization_id = ${actor.orgId} AND invoice_id = ${invoiceId} AND status = 'reported' LIMIT 1`)
    ).rows;
    if (pending) throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Ya reportaste un pago de esta factura. Lo estamos revisando.');

    await tx.execute(sql`
      INSERT INTO payments (organization_id, invoice_id, amount, currency, method, paid_on, reference, reported_by)
      VALUES (${actor.orgId}, ${invoiceId}, ${input.amount}, ${invoice.currency}, ${input.method}, ${input.paidOn}::date, ${input.reference}, ${actor.userId})`);

    if (this.env.BILLING_NOTIFY_EMAIL) {
      const org = (await tx.execute<{ name: string; slug: string }>(sql`SELECT name, slug FROM organizations WHERE id = ${actor.orgId}`)).rows[0];
      const mail = layout({
        orgName: 'Plataforma',
        title: `Pago reportado: ${invoice.number}`,
        paragraphs: [
          `${org?.name ?? 'Una organización'} (${org?.slug ?? actor.orgId}) reportó un pago de ${formatMoney(input.amount, invoice.currency)} para la factura ${invoice.number} de ${formatMoney(Number(invoice.amount), invoice.currency)}.`,
          `Forma: ${input.method}. Referencia: ${input.reference}. Fecha del pago: ${input.paidOn}.`,
          'Revisalo con «pnpm --filter @sn/api billing pagos» y confirmalo o rechazalo.',
        ],
      });
      try {
        await this.mail.send({ to: this.env.BILLING_NOTIFY_EMAIL, subject: `Pago reportado: ${invoice.number}`, ...mail });
      } catch (err) {
        this.logger.error(`No se pudo avisar del pago reportado: ${(err as Error).message}`);
      }
    }
    return this.buildOverview(tx, actor.orgId);
  }

  /** Pagos por revisar (herramienta del proveedor), del más viejo al más nuevo. */
  async reportedPayments(): Promise<ReportedPayment[]> {
    return this.db.asSystem(async (tx) => {
      const rows = (
        await tx.execute<{
          id: string;
          organizationSlug: string;
          organizationName: string;
          invoiceNumber: string;
          invoiceAmount: string;
          amount: string;
          currency: string;
          method: PaymentMethod;
          reference: string;
          paidOn: string;
          createdAt: Date;
        }>(sql`
          SELECT p.id, o.slug::text AS "organizationSlug", o.name AS "organizationName", i.number AS "invoiceNumber",
                 i.amount AS "invoiceAmount", p.amount, p.currency, p.method, p.reference, p.paid_on::text AS "paidOn", p.created_at AS "createdAt"
            FROM payments p
            JOIN invoices i ON i.organization_id = p.organization_id AND i.id = p.invoice_id
            JOIN organizations o ON o.id = p.organization_id
           WHERE p.status = 'reported'
           ORDER BY p.created_at
           LIMIT 100`)
      ).rows;
      return rows.map((r) => ({
        ...r,
        invoiceAmount: Number(r.invoiceAmount),
        amount: Number(r.amount),
        createdAt: new Date(r.createdAt).toISOString(),
      }));
    });
  }

  /**
   * El proveedor confirma un pago (o la pasarela, cuando exista). Si con él la
   * factura queda cubierta, se marca pagada y la suscripción toma su plan y su
   * período; la organización vuelve a estar activa si no debe otras.
   */
  async confirmPayment(paymentId: string, actorUserId: string | null = null): Promise<{ invoicePaid: boolean }> {
    const result = await this.db.asSystem(async (tx) => {
      const payment = (
        await tx.execute<{ organizationId: string; invoiceId: string; status: PaymentStatus }>(sql`
          SELECT organization_id AS "organizationId", invoice_id AS "invoiceId", status FROM payments WHERE id = ${paymentId} FOR UPDATE`)
      ).rows[0];
      if (!payment) throw ApiError.notFound('No encontramos ese pago.');
      if (payment.status !== 'reported') throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Ese pago ya fue revisado.');
      const orgId = payment.organizationId;
      await tx.execute(sql`SELECT set_config('app.org_id', ${orgId}, true)`);
      await tx.execute(sql`UPDATE payments SET status = 'confirmed', reviewed_at = now() WHERE organization_id = ${orgId} AND id = ${paymentId}`);

      const invoice = (
        await tx.execute<InvoiceRow & { confirmed: string }>(sql`
          SELECT i.id, i.organization_id AS "organizationId", i.subscription_id AS "subscriptionId", i.plan_id AS "planId", i.number,
                 i.amount, i.currency, i.status, i.period_start::text AS "periodStart", i.period_end::text AS "periodEnd", i.due_date::text AS "dueDate",
                 (SELECT COALESCE(sum(p.amount), 0) FROM payments p
                   WHERE p.organization_id = i.organization_id AND p.invoice_id = i.id AND p.status = 'confirmed') AS confirmed
            FROM invoices i WHERE i.organization_id = ${orgId} AND i.id = ${payment.invoiceId}
            FOR UPDATE`)
      ).rows[0]!;
      const paid = invoice.status !== 'paid' && invoice.status !== 'void' && Number(invoice.confirmed) >= Number(invoice.amount);
      if (paid) await this.applyPaidInvoice(tx, invoice, actorUserId);
      return { orgId, invoice, paid };
    });

    // Avisos fuera de la transacción del pago: si fallan, el pago queda confirmado igual.
    await this.notifyOwners(result.orgId, {
      key: `paid:${paymentId}`,
      title: result.paid ? 'Recibimos tu pago' : 'Confirmamos tu pago',
      body: result.paid
        ? `La factura ${result.invoice.number} quedó pagada. Gracias.`
        : `Confirmamos un pago de la factura ${result.invoice.number}; todavía falta una parte.`,
    });
    return { invoicePaid: result.paid };
  }

  private async applyPaidInvoice(tx: Tx, invoice: InvoiceRow, actorUserId: string | null): Promise<void> {
    const orgId = invoice.organizationId;
    await tx.execute(sql`UPDATE invoices SET status = 'paid', paid_at = now() WHERE organization_id = ${orgId} AND id = ${invoice.id}`);

    const sub = (
      await tx.execute<SubRow & { orgStatus: OrganizationStatus; suspensionReason: string | null }>(sql`
        SELECT s.id, s.organization_id AS "organizationId", s.plan_id AS "planId", s.next_plan_id AS "nextPlanId", s.status,
               o.status AS "orgStatus", o.suspension_reason AS "suspensionReason"
          FROM subscriptions s JOIN organizations o ON o.id = s.organization_id
         WHERE s.organization_id = ${orgId} AND s.id = ${invoice.subscriptionId}
         FOR UPDATE OF s, o`)
    ).rows[0]!;
    if (!CURRENT_SUB.includes(sub.status)) return; // cancelada o vencida: el pago queda registrado y nada más.

    const stillOverdue = (
      await tx.execute<{ n: number }>(sql`
        SELECT count(*)::int AS n FROM invoices
         WHERE organization_id = ${orgId} AND subscription_id = ${sub.id} AND status = 'overdue'`)
    ).rows[0]!.n;
    const newStatus: SubscriptionStatus = stillOverdue ? 'past_due' : 'active';

    // Toma el plan, el precio y el período de la factura (sin retroceder si ya pagó uno más nuevo).
    await tx.execute(sql`
      UPDATE subscriptions s
         SET plan_id = ${invoice.planId},
             price = ${invoice.amount},
             currency = ${invoice.currency},
             status = ${newStatus},
             next_plan_id = CASE WHEN s.next_plan_id = ${invoice.planId} THEN NULL ELSE s.next_plan_id END,
             current_period_start = (${invoice.periodStart}::date::timestamp AT TIME ZONE o.timezone),
             current_period_end = GREATEST(s.current_period_end, ((${invoice.periodEnd}::date + 1)::timestamp AT TIME ZONE o.timezone)),
             updated_at = now()
        FROM organizations o
       WHERE o.id = s.organization_id AND s.organization_id = ${orgId} AND s.id = ${sub.id}`);

    // La organización vuelve a la normalidad si la detuvo el cobro, no si la suspendió el proveedor por otra razón.
    const manualSuspension = sub.orgStatus === 'suspended' && sub.suspensionReason !== 'non_payment';
    if (!manualSuspension && ['trial', 'active', 'past_due', 'suspended'].includes(sub.orgStatus)) {
      const orgStatus: OrganizationStatus = stillOverdue ? 'past_due' : 'active';
      await tx.execute(sql`
        UPDATE organizations SET status = ${orgStatus}, suspended_at = NULL, suspension_reason = NULL, updated_at = now()
         WHERE id = ${orgId}`);
    }

    await this.recordEvent(tx, orgId, sub.id, 'payment_received', actorUserId, { invoice: invoice.number, amount: Number(invoice.amount) });
    if (sub.planId !== invoice.planId) {
      await this.recordEvent(tx, orgId, sub.id, 'plan_changed', actorUserId, { invoice: invoice.number, from: sub.planId, to: invoice.planId });
    }
    if (sub.status === 'trialing') {
      await this.recordEvent(tx, orgId, sub.id, 'activated', actorUserId, { invoice: invoice.number });
    } else if ((sub.status === 'past_due' || sub.status === 'suspended') && newStatus === 'active') {
      await this.recordEvent(tx, orgId, sub.id, 'reactivated', actorUserId, { invoice: invoice.number });
    }
  }

  /** El proveedor rechaza un pago reportado (no encontró la transferencia, monto distinto…). */
  async rejectPayment(paymentId: string, reason: string): Promise<void> {
    const text = reason.trim();
    if (!text || text.length > BILLING_RULES.rejectionMax) {
      throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, `Escribí el motivo (hasta ${BILLING_RULES.rejectionMax} caracteres).`);
    }
    const row = await this.db.asSystem(async (tx) => {
      const r = (
        await tx.execute<{ organizationId: string; number: string }>(sql`
          UPDATE payments p SET status = 'rejected', reviewed_at = now(), rejection_reason = ${text}
            FROM invoices i
           WHERE p.id = ${paymentId} AND p.status = 'reported'
             AND i.organization_id = p.organization_id AND i.id = p.invoice_id
          RETURNING p.organization_id AS "organizationId", i.number`)
      ).rows[0];
      if (!r) throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Ese pago no existe o ya fue revisado.');
      return r;
    });
    await this.notifyOwners(row.organizationId, {
      key: `rejected:${paymentId}`,
      title: 'No pudimos confirmar tu pago',
      body: `El pago reportado de la factura ${row.number} no se confirmó: ${text}`,
    });
  }

  /** El proveedor alarga la prueba de una organización (soporte, demostraciones). */
  async extendTrial(slug: string, days: number): Promise<{ trialEndsAt: string }> {
    if (!Number.isInteger(days) || days < 1 || days > 90) throw new Error('Los días van de 1 a 90.');
    return this.db.asSystem(async (tx) => {
      const org = (await tx.execute<{ id: string }>(sql`SELECT id FROM organizations WHERE slug = ${slug}`)).rows[0];
      if (!org) throw new Error(`No existe la organización «${slug}».`);
      const sub = (
        await tx.execute<{ id: string; trialEndsAt: Date }>(sql`
          UPDATE subscriptions
             SET trial_ends_at = GREATEST(trial_ends_at, now()) + make_interval(days => ${days}), updated_at = now()
           WHERE organization_id = ${org.id} AND status = 'trialing'
          RETURNING id, trial_ends_at AS "trialEndsAt"`)
      ).rows[0];
      if (!sub) throw new Error('La organización no está en prueba.');
      await tx.execute(sql`
        UPDATE organizations SET trial_ends_at = ${sub.trialEndsAt}, updated_at = now() WHERE id = ${org.id} AND status = 'trial'`);
      await this.recordEvent(tx, org.id, sub.id, 'trial_extended', null, { days });
      return { trialEndsAt: new Date(sub.trialEndsAt).toISOString() };
    });
  }

  // ---------------------------------------------------------------------------
  // Ciclo del trabajador (cada hora)
  // ---------------------------------------------------------------------------

  /**
   * Avisos de fin de prueba, facturas de renovación, facturas vencidas y
   * suspensión por falta de pago después de los días de gracia (D134).
   */
  async runCycle(): Promise<CycleResult> {
    const result: CycleResult = { trialNotices: 0, invoicesIssued: 0, overdue: 0, suspended: 0 };
    if (!this.enabled) return result;
    result.trialNotices = await this.trialNotices();
    result.invoicesIssued = await this.issueRenewals();
    result.overdue = await this.markOverdue();
    result.suspended = await this.suspendUnpaid();
    return result;
  }

  private async trialNotices(): Promise<number> {
    const rows = await this.db.asSystem(
      async (tx) =>
        (
          await tx.execute<{ organizationId: string; id: string; trialEndsAt: Date; ended: boolean; hasInvoice: boolean }>(sql`
            SELECT s.organization_id AS "organizationId", s.id, s.trial_ends_at AS "trialEndsAt", s.trial_ends_at <= now() AS ended,
                   EXISTS (SELECT 1 FROM invoices i WHERE i.organization_id = s.organization_id AND i.subscription_id = s.id
                                                      AND i.status IN ('open','overdue')) AS "hasInvoice"
              FROM subscriptions s
             WHERE s.status = 'trialing'
               AND s.trial_ends_at > now() - interval '7 days'
               AND s.trial_ends_at <= now() + make_interval(days => ${BILLING_RULES.trialNoticeDays})
             ORDER BY s.trial_ends_at
             LIMIT ${CYCLE_BATCH}`)
        ).rows,
    );
    let sent = 0;
    for (const r of rows) {
      const next = r.hasInvoice ? 'Pagá la primera mensualidad' : 'Elegí un plan y pagá la primera mensualidad';
      const n = await this.notifyOwners(
        r.organizationId,
        r.ended
          ? { key: `trial-ended:${r.id}`, title: 'Terminó la prueba gratis', body: `${next} para que el equipo y los clientes sigan entrando.` }
          : { key: `trial-ending:${r.id}`, title: 'La prueba gratis está por terminar', body: `${next} antes de que termine para no perder el acceso.` },
      );
      if (n) sent++;
    }
    return sent;
  }

  private async issueRenewals(): Promise<number> {
    const issued = await this.db.asSystem(async (tx) => {
      const due = (
        await tx.execute<SubRow & { periodStart: string }>(sql`
          SELECT s.id, s.organization_id AS "organizationId", s.plan_id AS "planId", s.next_plan_id AS "nextPlanId", s.status,
                 (s.current_period_end AT TIME ZONE o.timezone)::date::text AS "periodStart"
            FROM subscriptions s
            JOIN organizations o ON o.id = s.organization_id
           WHERE s.status = 'active'
             AND s.current_period_end <= now() + make_interval(days => ${BILLING_RULES.renewalNoticeDays})
             -- Subconsulta escalar a propósito: busca por la llave única de cada candidata en vez de
             -- recorrer todas las facturas pagadas (con un anti-join el planificador lee la tabla entera).
             AND (SELECT i.id FROM invoices i
                   WHERE i.organization_id = s.organization_id AND i.subscription_id = s.id
                     AND i.period_start = (s.current_period_end AT TIME ZONE o.timezone)::date AND i.status <> 'void'
                   LIMIT 1) IS NULL
           LIMIT ${CYCLE_BATCH}
           FOR UPDATE OF s SKIP LOCKED`)
      ).rows;
      const out: InvoiceRow[] = [];
      for (const s of due) {
        const plan = await this.planById(tx, s.nextPlanId ?? s.planId);
        out.push(await this.issueInvoice(tx, { orgId: s.organizationId, subscriptionId: s.id, plan, periodStart: s.periodStart, dueDate: s.periodStart }));
      }
      return out;
    });
    for (const i of issued) {
      await this.notifyOwners(i.organizationId, {
        key: `invoice:${i.id}`,
        title: `Factura ${i.number} por pagar`,
        body: `La mensualidad del ${formatLongDate(i.periodStart)} al ${formatLongDate(i.periodEnd)} es de ${formatMoney(Number(i.amount), i.currency)} y vence el ${formatLongDate(i.dueDate)}.`,
      });
    }
    return issued.length;
  }

  private async markOverdue(): Promise<number> {
    const marked = await this.db.asSystem(async (tx) => {
      const rows = (
        await tx.execute<{ organizationId: string; id: string; number: string; subscriptionId: string }>(sql`
          UPDATE invoices i SET status = 'overdue'
           WHERE (i.organization_id, i.id) IN (
                   SELECT q.organization_id, q.id
                     FROM invoices q JOIN organizations o ON o.id = q.organization_id
                    WHERE q.status = 'open'
                      AND q.due_date < current_date + 1
                      AND q.due_date < (now() AT TIME ZONE o.timezone)::date
                    LIMIT ${CYCLE_BATCH}
                    FOR UPDATE OF q SKIP LOCKED)
          RETURNING i.organization_id AS "organizationId", i.id, i.number, i.subscription_id AS "subscriptionId"`)
      ).rows;
      const notices: typeof rows = [];
      for (const r of rows) {
        // Una suscripción al día pasa a morosa (sigue entrando, D134). En la prueba no cambia: la prueba vencida ya detiene la entrada.
        const changed = (
          await tx.execute<{ id: string }>(sql`
            UPDATE subscriptions SET status = 'past_due', updated_at = now()
             WHERE organization_id = ${r.organizationId} AND id = ${r.subscriptionId} AND status = 'active'
            RETURNING id`)
        ).rows[0];
        if (changed) {
          await tx.execute(sql`UPDATE organizations SET status = 'past_due', updated_at = now() WHERE id = ${r.organizationId} AND status = 'active'`);
          await this.recordEvent(tx, r.organizationId, r.subscriptionId, 'past_due', null, { invoice: r.number });
          notices.push(r);
        }
      }
      return { count: rows.length, notices };
    });
    for (const r of marked.notices) {
      await this.notifyOwners(r.organizationId, {
        key: `overdue:${r.id}`,
        title: `La factura ${r.number} venció`,
        body: `Pagala en los próximos ${this.env.BILLING_GRACE_DAYS} días para que el acceso no se detenga.`,
      });
    }
    return marked.count;
  }

  private async suspendUnpaid(): Promise<number> {
    const grace = this.env.BILLING_GRACE_DAYS;
    const suspended = await this.db.asSystem(async (tx) => {
      const rows = (
        await tx.execute<{ organizationId: string; id: string; invoiceId: string; number: string }>(sql`
          SELECT DISTINCT ON (s.organization_id) s.organization_id AS "organizationId", s.id, i.id AS "invoiceId", i.number
            FROM invoices i
            JOIN subscriptions s ON s.organization_id = i.organization_id AND s.id = i.subscription_id
            JOIN organizations o ON o.id = i.organization_id
           WHERE i.status = 'overdue'
             AND i.due_date < current_date + 1 - ${grace}::int
             AND i.due_date + ${grace}::int < (now() AT TIME ZONE o.timezone)::date
             AND s.status = 'past_due'
           ORDER BY s.organization_id, i.due_date
           LIMIT ${CYCLE_BATCH}`)
      ).rows;
      for (const r of rows) {
        await tx.execute(sql`UPDATE subscriptions SET status = 'suspended', updated_at = now() WHERE organization_id = ${r.organizationId} AND id = ${r.id}`);
        await tx.execute(sql`
          UPDATE organizations SET status = 'suspended', suspended_at = now(), suspension_reason = 'non_payment', updated_at = now()
           WHERE id = ${r.organizationId} AND status = 'past_due'`);
        await this.recordEvent(tx, r.organizationId, r.id, 'suspended', null, { reason: 'non_payment', invoice: r.number });
      }
      return rows;
    });
    for (const r of suspended) {
      await this.notifyOwners(r.organizationId, {
        key: `suspended:${r.invoiceId}`,
        title: 'El acceso quedó detenido por falta de pago',
        body: `La factura ${r.number} sigue sin pagar. Al pagarla, el equipo y los clientes vuelven a entrar; los datos están intactos.`,
      });
    }
    return suspended.length;
  }

  /**
   * Avisa a quienes manejan el cobro. Los avisos del cobro salen aunque la
   * organización esté detenida (el envío los reconoce por su llave, D134).
   */
  private async notifyOwners(orgId: string, notice: { key: string; title: string; body: string }): Promise<number> {
    try {
      return await this.db.asSystem(
        async () => {
          let n = 0;
          for (const userId of await this.iam.userIdsWithPermission(orgId, 'billing.manage')) {
            const created = await this.notifications.notify({
              orgId,
              userId,
              category: 'system',
              title: notice.title,
              body: notice.body,
              url: BILLING_URL,
              dedupeKey: `${BILLING_NOTICE_PREFIX}${notice.key}:${userId}`,
            });
            if (created) n++;
          }
          return n;
        },
        { orgId },
      );
    } catch (err) {
      this.logger.error(`No se pudo dejar el aviso de cobro: ${(err as Error).message}`);
      return 0;
    }
  }
}
