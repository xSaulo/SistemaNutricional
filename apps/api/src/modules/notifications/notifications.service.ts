import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AppNotification,
  DEFAULT_NOTIFICATION_PREFERENCES,
  ERROR_CODES,
  NOTIFICATION_CATEGORIES,
  NotificationCategory,
  NotificationPreference,
  NotificationPreferencesInput,
  NotificationsQuery,
  Page,
  PushConfig,
  PushSubscriptionInput,
} from '@sn/shared';
import { and, desc, eq, getTableColumns, inArray, isNull, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { DatabaseService } from '../../database/database.service';
import { notificationPreferences, notifications, pushSubscriptions } from '../../database/schema';
import { PushService } from './push.service';

type NotificationRow = typeof notifications.$inferSelect;

export interface NotifyInput {
  orgId: string;
  userId: string;
  clientId?: string | null;
  category: NotificationCategory;
  title: string;
  body?: string | null;
  /** Dirección dentro de la app ("/portal/checklist"). */
  url?: string | null;
  /**
   * Evita repetir el mismo aviso. Solo sirve donde se ven los avisos de esa
   * persona (el trabajador, o la persona misma): dentro de una petición, RLS
   * esconde los avisos de los demás.
   */
  dedupeKey?: string | null;
}

/** Tope del contador de no leídos que se muestra ("99+"). */
export const UNREAD_CAP = 99;

/** El cursor lleva la hora con microsegundos (Date solo guarda milésimas y se saltaría avisos). */
function encodeCursor(createdAt: string, id: string): string {
  return Buffer.from(JSON.stringify([createdAt, id])).toString('base64url');
}

function decodeCursor(cursor: string): [string, string] | null {
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && v.length === 2 && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v[0]) && /^[0-9a-f-]{36}$/i.test(v[1])) return v as [string, string];
  } catch {
    // cursor dañado
  }
  return null;
}

export const notificationDto = (n: NotificationRow): AppNotification => ({
  id: n.id,
  category: n.category,
  title: n.title,
  body: n.body,
  url: typeof n.data?.url === 'string' ? n.data.url : null,
  createdAt: n.createdAt.toISOString(),
  readAt: n.readAt ? n.readAt.toISOString() : null,
});

/**
 * Avisos de cada persona: los crea (en cola) y los muestra en su bandeja. Por
 * dónde sale cada aviso (push, correo o solo la bandeja) lo decide el
 * trabajador al mandarlo, porque ahí ve las preferencias y los dispositivos
 * de quien lo recibe (D80).
 */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly push: PushService,
  ) {}

  /** Deja un aviso en la cola. Devuelve false si ya existía uno con la misma llave. */
  async notify(input: NotifyInput): Promise<boolean> {
    const tx = this.db.tx();
    if (input.dedupeKey) {
      const [dup] = await tx
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(eq(notifications.organizationId, input.orgId), eq(notifications.dedupeKey, input.dedupeKey)))
        .limit(1);
      if (dup) return false;
    }
    // Sin RETURNING: quien crea el aviso puede no tener permiso de leerlo (es de otra persona).
    await tx.insert(notifications).values({
      organizationId: input.orgId,
      userId: input.userId,
      clientId: input.clientId ?? null,
      category: input.category,
      title: input.title,
      body: input.body ?? null,
      data: input.url ? { url: input.url } : {},
      channel: 'in_app',
      status: 'queued',
      dedupeKey: input.dedupeKey ?? null,
    });
    return true;
  }

  // ---------------------------------------------------------------------------
  // Bandeja
  // ---------------------------------------------------------------------------

  async inbox(actor: Actor, query: NotificationsQuery): Promise<Page<AppNotification>> {
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    if (query.cursor && !cursor) throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'La página pedida no es válida.');
    const rows = await this.db
      .tx()
      .select({
        ...getTableColumns(notifications),
        cursorAt: sql<string>`to_char(${notifications.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      })
      .from(notifications)
      .where(
        and(
          eq(notifications.organizationId, actor.orgId),
          eq(notifications.userId, actor.userId),
          query.unread ? isNull(notifications.readAt) : undefined,
          cursor ? sql`(${notifications.createdAt}, ${notifications.id}) < (${cursor[0]}::timestamptz, ${cursor[1]}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    return { items: page.map(notificationDto), nextCursor: rows.length > query.limit && last ? encodeCursor(last.cursorAt, last.id) : null };
  }

  /** Cuántos sin leer, hasta UNREAD_CAP + 1 (no cuenta más allá). */
  async unreadCount(actor: Actor): Promise<number> {
    const [row] = await this.db.tx().execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM (
        SELECT 1 FROM ${notifications}
         WHERE ${notifications.organizationId} = ${actor.orgId} AND ${notifications.userId} = ${actor.userId}
           AND ${notifications.readAt} IS NULL
         LIMIT ${UNREAD_CAP + 1}
      ) t`).then((r) => r.rows);
    return row?.n ?? 0;
  }

  async markRead(actor: Actor, id: string): Promise<void> {
    const [row] = await this.db
      .tx()
      .select({ readAt: notifications.readAt })
      .from(notifications)
      .where(and(eq(notifications.organizationId, actor.orgId), eq(notifications.userId, actor.userId), eq(notifications.id, id)))
      .limit(1);
    if (!row) throw ApiError.notFound('No encontramos ese aviso.');
    if (row.readAt) return;
    await this.db
      .tx()
      .update(notifications)
      .set({ readAt: sql`now()` })
      .where(and(eq(notifications.organizationId, actor.orgId), eq(notifications.userId, actor.userId), eq(notifications.id, id), isNull(notifications.readAt)));
  }

  async markAllRead(actor: Actor): Promise<void> {
    await this.db
      .tx()
      .update(notifications)
      .set({ readAt: sql`now()` })
      .where(and(eq(notifications.organizationId, actor.orgId), eq(notifications.userId, actor.userId), isNull(notifications.readAt)));
  }

  // ---------------------------------------------------------------------------
  // Preferencias
  // ---------------------------------------------------------------------------

  /** Preferencias de varias personas de una organización, con los valores por defecto. */
  async preferencesFor(orgId: string, userIds: readonly string[]): Promise<Map<string, Map<NotificationCategory, { push: boolean; email: boolean }>>> {
    const result = new Map<string, Map<NotificationCategory, { push: boolean; email: boolean }>>();
    for (const u of userIds) {
      result.set(u, new Map(NOTIFICATION_CATEGORIES.map((c) => [c, { ...DEFAULT_NOTIFICATION_PREFERENCES[c] }])));
    }
    if (!userIds.length) return result;
    const rows = await this.db
      .tx()
      .select()
      .from(notificationPreferences)
      .where(and(eq(notificationPreferences.organizationId, orgId), inArray(notificationPreferences.userId, [...userIds])));
    for (const r of rows) {
      const pref = result.get(r.userId)?.get(r.category);
      if (!pref) continue;
      if (r.channel === 'push') pref.push = r.enabled;
      if (r.channel === 'email') pref.email = r.enabled;
    }
    return result;
  }

  async preferences(actor: Actor): Promise<NotificationPreference[]> {
    const prefs = (await this.preferencesFor(actor.orgId, [actor.userId])).get(actor.userId)!;
    return NOTIFICATION_CATEGORIES.map((category) => ({ category, ...prefs.get(category)! }));
  }

  async savePreferences(actor: Actor, input: NotificationPreferencesInput): Promise<NotificationPreference[]> {
    const rows = input.preferences.flatMap((p) =>
      (['push', 'email'] as const).map((channel) => ({
        organizationId: actor.orgId,
        userId: actor.userId,
        channel,
        category: p.category,
        enabled: p[channel],
      })),
    );
    await this.db
      .tx()
      .insert(notificationPreferences)
      .values(rows)
      .onConflictDoUpdate({
        target: [notificationPreferences.organizationId, notificationPreferences.userId, notificationPreferences.channel, notificationPreferences.category],
        set: { enabled: sql`excluded.enabled` },
      });
    return this.preferences(actor);
  }

  // ---------------------------------------------------------------------------
  // Dispositivos (push web)
  // ---------------------------------------------------------------------------

  pushConfig(): PushConfig {
    return { enabled: this.push.enabled, publicKey: this.push.publicKey };
  }

  async subscribe(actor: Actor, input: PushSubscriptionInput, userAgent: string | null): Promise<void> {
    if (!this.push.enabled) throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Este servidor todavía no tiene configuradas las notificaciones push.');
    await this.db
      .tx()
      .execute(sql`SELECT app.register_push_subscription(${input.endpoint}, ${input.keys.p256dh}, ${input.keys.auth}, ${userAgent?.slice(0, 300) ?? null})`);
  }

  /** Quita el dispositivo de esta persona (las políticas impiden tocar los de otras). */
  async unsubscribe(actor: Actor, endpoint: string): Promise<void> {
    await this.db.tx().delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, actor.userId), eq(pushSubscriptions.endpoint, endpoint)));
  }
}
