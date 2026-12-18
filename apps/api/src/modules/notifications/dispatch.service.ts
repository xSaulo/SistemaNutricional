import { Inject, Injectable, Logger } from '@nestjs/common';
import { NotificationChannel } from '@sn/shared';
import { and, eq, getTableColumns, inArray, isNull, sql } from 'drizzle-orm';
import { ENV, Env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { notifications, pushSubscriptions } from '../../database/schema';
import { UsersService } from '../auth/users.service';
import { MailService } from '../mail/mail.service';
import { layout } from '../mail/templates';
import { OrganizationsService } from '../platform/organizations.service';
import { NotificationsService } from './notifications.service';
import { PushService } from './push.service';
import { BILLING_NOTICE_PREFIX } from '../platform/billing/billing-notices';

/** El aviso con su created_at como texto: Date pierde los microsegundos y la llave de la partición los necesita. */
type NotificationRow = typeof notifications.$inferSelect & { createdAtRaw: string };
type SubscriptionRow = typeof pushSubscriptions.$inferSelect;

/** Mientras se manda, el aviso queda reservado este tiempo; si el trabajador cae, otro lo retoma. */
const LEASE_MS = 5 * 60_000;
/** Intentos de correo antes de darlo por fallido. */
const MAX_ATTEMPTS = 3;
const BATCH = 100;

/** Organizaciones que reciben avisos: en prueba vigente o al día. */
const ORG_ACTIVE = new Set(['trial', 'active', 'past_due']);

interface Outcome {
  channel: NotificationChannel;
  status: 'sent' | 'failed' | 'queued';
  error: string | null;
  retryAt?: Date;
}

/**
 * Manda los avisos en cola (D80, D81). Por cada aviso decide el canal según
 * las preferencias de quien lo recibe: push a sus dispositivos; si no tiene
 * o ninguno responde, correo; si tampoco, queda solo en la bandeja. Corre en
 * el trabajador con el rol sn_system: toma los avisos con SKIP LOCKED y los
 * reserva unos minutos, así dos trabajadores no mandan el mismo.
 */
@Injectable()
export class DispatchService {
  private readonly logger = new Logger('Avisos');

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly db: DatabaseService,
    private readonly notificationsService: NotificationsService,
    private readonly push: PushService,
    private readonly mail: MailService,
    private readonly users: UsersService,
    private readonly organizations: OrganizationsService,
  ) {}

  /** Manda todo lo que ya tocaba. Devuelve cuántos avisos procesó. */
  async dispatchDue(now: Date = new Date()): Promise<number> {
    let total = 0;
    for (;;) {
      const batch = await this.claim(now);
      for (const n of batch) {
        try {
          await this.deliver(n);
        } catch (err) {
          this.logger.error(`No se pudo procesar un aviso: ${(err as Error).message}`);
        }
      }
      total += batch.length;
      if (batch.length < BATCH) return total;
    }
  }

  private claim(now: Date): Promise<NotificationRow[]> {
    return this.db.asSystem(async (tx) => {
      const lease = new Date(now.getTime() + LEASE_MS);
      const res = await tx.execute<{ organization_id: string; created_at: string; id: string }>(sql`
        UPDATE ${notifications} n
           SET scheduled_for = ${lease}, attempts = n.attempts + 1
          FROM (SELECT organization_id, created_at, id FROM ${notifications}
                 WHERE status = 'queued' AND scheduled_for <= ${now}
                 ORDER BY scheduled_for
                 LIMIT ${BATCH}
                 FOR UPDATE SKIP LOCKED) q
         WHERE n.organization_id = q.organization_id AND n.created_at = q.created_at AND n.id = q.id
        RETURNING n.organization_id, n.created_at::text AS created_at, n.id`);
      if (!res.rows.length) return [];
      const keys = sql.join(
        res.rows.map((r) => sql`(${r.organization_id}::uuid, ${r.created_at}::timestamptz, ${r.id}::uuid)`),
        sql`, `,
      );
      return tx
        .select({ ...getTableColumns(notifications), createdAtRaw: sql<string>`${notifications.createdAt}::text` })
        .from(notifications)
        .where(and(sql`(${notifications.organizationId}, ${notifications.createdAt}, ${notifications.id}) IN (${keys})`, eq(notifications.status, 'queued')));
    });
  }

  private async deliver(n: NotificationRow): Promise<void> {
    // Lectura de lo necesario, con el contexto de la organización del aviso.
    const ctx = await this.db.asSystem(
      async () => {
        const org = await this.organizations.getAccessInfo(n.organizationId);
        const user = await this.users.findAccountById(n.userId);
        const prefs = (await this.notificationsService.preferencesFor(n.organizationId, [n.userId])).get(n.userId)!.get(n.category)!;
        const subs = prefs.push && this.push.enabled ? await this.activeSubscriptions(n.userId) : [];
        return { org, user, prefs, subs };
      },
      { orgId: n.organizationId },
    );

    let outcome: Outcome;
    // Los avisos del cobro salen aunque la organización esté detenida: dicen cómo volver a entrar (D134).
    const billingNotice = !!n.dedupeKey?.startsWith(BILLING_NOTICE_PREFIX) && ctx.org?.status !== 'cancelled' && ctx.org?.status !== 'archived';
    const orgOk =
      ctx.org &&
      (billingNotice || (ORG_ACTIVE.has(ctx.org.status) && !(ctx.org.status === 'trial' && ctx.org.trialEndsAt && ctx.org.trialEndsAt.getTime() < Date.now())));
    if (!ctx.org || !ctx.user || ctx.user.status === 'disabled' || !orgOk) {
      outcome = { channel: 'in_app', status: 'failed', error: 'La cuenta o la organización no reciben avisos.' };
    } else {
      const url = n.data?.url ? `${this.env.WEB_URL_TEMPLATE.replace('{slug}', ctx.org.slug)}${n.data.url}` : null;
      outcome = { channel: 'in_app', status: 'sent', error: null };
      let pushed = false;
      const gone: string[] = [];
      const failed: string[] = [];
      for (const s of ctx.subs) {
        const r = await this.push.send(s, { title: n.title, body: n.body, url, tag: n.id });
        if (r === 'ok') pushed = true;
        else if (r === 'gone') gone.push(s.id);
        else failed.push(s.id);
      }
      await this.recordPushResults(ctx.subs, pushed, gone, failed);
      if (pushed) {
        outcome = { channel: 'push', status: 'sent', error: null };
      } else if (ctx.prefs.email && ctx.user.email) {
        const mail = layout({
          orgName: ctx.org.name,
          title: n.title,
          paragraphs: n.body ? [n.body] : [],
          action: url ? { label: 'Abrir', url } : undefined,
        });
        try {
          await this.mail.send({ to: ctx.user.email, subject: n.title, ...mail });
          outcome = { channel: 'email', status: 'sent', error: null };
        } catch (err) {
          outcome =
            n.attempts >= MAX_ATTEMPTS
              ? { channel: 'email', status: 'failed', error: 'No se pudo enviar el correo.' }
              : { channel: 'email', status: 'queued', error: (err as Error).message.slice(0, 200), retryAt: new Date(Date.now() + n.attempts * LEASE_MS) };
        }
      }
    }

    await this.db.asSystem(async (tx) => {
      await tx
        .update(notifications)
        .set({
          channel: outcome.channel,
          status: outcome.status,
          error: outcome.error,
          sentAt: outcome.status === 'sent' ? sql`now()` : null,
          ...(outcome.retryAt ? { scheduledFor: outcome.retryAt } : {}),
        })
        .where(and(eq(notifications.organizationId, n.organizationId), sql`${notifications.createdAt} = ${n.createdAtRaw}::timestamptz`, eq(notifications.id, n.id)));
    });
  }

  private activeSubscriptions(userId: string): Promise<SubscriptionRow[]> {
    return this.db
      .tx()
      .select()
      .from(pushSubscriptions)
      .where(and(eq(pushSubscriptions.userId, userId), isNull(pushSubscriptions.revokedAt)));
  }

  /** Dispositivos borrados se dan de baja; los que fallan suman fallas y a las 10 seguidas se dan de baja. */
  private async recordPushResults(subs: readonly SubscriptionRow[], pushed: boolean, gone: string[], failed: string[]): Promise<void> {
    if (!subs.length) return;
    const ok = subs.filter((s) => !gone.includes(s.id) && !failed.includes(s.id)).map((s) => s.id);
    await this.db.asSystem(async (tx) => {
      if (ok.length && pushed) await tx.update(pushSubscriptions).set({ lastSuccessAt: sql`now()`, failureCount: 0 }).where(inArray(pushSubscriptions.id, ok));
      if (gone.length) await tx.update(pushSubscriptions).set({ revokedAt: sql`now()` }).where(inArray(pushSubscriptions.id, gone));
      if (failed.length)
        await tx
          .update(pushSubscriptions)
          .set({
            failureCount: sql`${pushSubscriptions.failureCount} + 1`,
            revokedAt: sql`CASE WHEN ${pushSubscriptions.failureCount} + 1 >= 10 THEN now() ELSE NULL END`,
          })
          .where(inArray(pushSubscriptions.id, failed));
    });
  }
}
