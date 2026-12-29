import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ChatMessage,
  ConversationsQuery,
  ConversationSummary,
  DAY_ACTIVITY_MESSAGES_MAX,
  DayMessage,
  ERROR_CODES,
  MESSAGE_RULES,
  MessagePage,
  messagePreview,
  MessagesQuery,
  Page,
} from '@sn/shared';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { DatabaseService } from '../../database/database.service';
import { ExportRow } from '../../database/export-rows';
import { conversationParticipants, conversations, messages, users } from '../../database/schema';
import { AuditService } from '../audit/audit.service';
import { ClientsService } from '../clients/clients.service';
import { NotificationsService } from '../notifications/notifications.service';

/** Hora con microsegundos como texto: Date solo guarda milésimas y el cursor se saltaría mensajes. */
const isoUs = (col: unknown) => sql<string>`to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

function encodeCursor(createdAt: string, id: string): string {
  return Buffer.from(JSON.stringify([createdAt, id])).toString('base64url');
}

function decodeCursor(cursor: string | undefined): [string, string] | null {
  if (!cursor) return null;
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && v.length === 2 && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v[0]) && /^[0-9a-f-]{36}$/i.test(v[1])) return v as [string, string];
  } catch {
    // cursor dañado
  }
  throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'La página pedida no es válida.');
}

/** Hasta qué mensaje se lee: el cursor de ese mensaje o el último del chat. */
const NEW_MESSAGES_MAX = 100;

interface Side {
  /** Quién lee o escribe. */
  actor: Actor;
  clientId: string;
  role: 'client' | 'professional';
}

type MessageRow = {
  id: string;
  created_at: string;
  sender_user_id: string;
  body: string | null;
  first_name: string | null;
  last_name: string | null;
};

/**
 * Chat entre el cliente y su equipo (D106 a D110). Un chat por cliente; lo
 * leen y contestan quienes pueden ver al cliente y tienen `messages.manage`.
 * La web pregunta por mensajes nuevos cada pocos segundos con el cursor del
 * último que tiene; el aviso (push o bandeja) sale solo con el primer mensaje
 * que la otra persona no ha leído.
 */
@Injectable()
export class MessagingService {
  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------------------
  // Equipo
  // ---------------------------------------------------------------------------

  async teamMessages(actor: Actor, clientId: string, query: MessagesQuery, meta: { ip?: string; userAgent?: string; requestId?: string } = {}): Promise<MessagePage> {
    await this.clients.assertAccess(actor, clientId);
    const page = await this.page({ actor, clientId, role: 'professional' }, query);
    // Abrir el chat queda en la bitácora; las consultas de mensajes nuevos no.
    if (!query.after) {
      await this.audit.record({
        organizationId: actor.orgId,
        actorUserId: actor.userId,
        action: 'read',
        entityType: 'messages',
        clientId,
        ip: meta.ip,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    }
    return page;
  }

  /**
   * Los mensajes de un lapso (seguimiento del día, D159): cuántos escribió el
   * cliente y cuántos el equipo, y los últimos del cliente completos. Si se
   * muestran mensajes, queda en la bitácora como abrir el chat.
   */
  async teamDigest(
    actor: Actor,
    clientId: string,
    from: Date,
    to: Date,
    meta: { ip?: string; userAgent?: string; requestId?: string } = {},
  ): Promise<{ fromClient: number; fromTeam: number; recent: DayMessage[] }> {
    await this.clients.assertAccess(actor, clientId);
    const conv = await this.findConversation(actor.orgId, clientId);
    const empty = { fromClient: 0, fromTeam: 0, recent: [] };
    if (!conv) return empty;
    const clientUserId = (await this.clients.labelsByClient(actor.orgId, [clientId])).get(clientId)?.userId ?? null;
    const res = await this.db.tx().execute<{ id: string; created_at: string; sender_user_id: string; body: string | null; total_client: number; total_team: number }>(sql`
      WITH day AS (
        SELECT m.id, m.created_at, m.sender_user_id, m.body
          FROM ${messages} m
         WHERE m.organization_id = ${actor.orgId} AND m.conversation_id = ${conv.id} AND m.deleted_at IS NULL
           AND m.created_at >= ${from.toISOString()}::timestamptz AND m.created_at < ${to.toISOString()}::timestamptz
      ), counted AS (
        SELECT *, count(*) FILTER (WHERE sender_user_id = ${clientUserId}) OVER () AS total_client,
               count(*) FILTER (WHERE sender_user_id IS DISTINCT FROM ${clientUserId}) OVER () AS total_team,
               row_number() OVER (PARTITION BY sender_user_id = ${clientUserId} ORDER BY created_at DESC, id DESC) AS rn
          FROM day
      )
      SELECT id, ${isoUs(sql`created_at`)} AS created_at, sender_user_id, body, total_client::int, total_team::int
        FROM counted
       WHERE rn <= ${DAY_ACTIVITY_MESSAGES_MAX}
       ORDER BY created_at, id`);
    if (!res.rows.length) return empty;
    const first = res.rows[0]!;
    const recent = res.rows
      .filter((r) => clientUserId !== null && r.sender_user_id === clientUserId)
      .map((r) => ({ id: r.id, body: r.body ?? '', createdAt: r.created_at }));
    if (recent.length) {
      await this.audit.record({
        organizationId: actor.orgId,
        actorUserId: actor.userId,
        action: 'read',
        entityType: 'messages',
        clientId,
        ip: meta.ip,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    }
    return { fromClient: Number(first.total_client), fromTeam: Number(first.total_team), recent };
  }

  async teamSend(actor: Actor, clientId: string, body: string): Promise<ChatMessage> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const label = (await this.clients.labelsByClient(actor.orgId, [clientId])).get(clientId);
    if (!label?.userId) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        ERROR_CODES.CONFLICT,
        'Este cliente todavía no tiene acceso al portal. Invitalo para que pueda leer y contestar los mensajes.',
      );
    }
    return this.send({ actor, clientId, role: 'professional' }, body, label.name);
  }

  async teamMarkRead(actor: Actor, clientId: string, upTo: string | undefined): Promise<void> {
    await this.clients.assertAccess(actor, clientId);
    await this.markRead({ actor, clientId, role: 'professional' }, upTo);
  }

  /**
   * Chats de los clientes que el actor puede ver, el de mensaje más reciente
   * primero. «Sin leer» cuenta solo en los clientes que atiende.
   */
  async conversations(actor: Actor, query: ConversationsQuery): Promise<Page<ConversationSummary>> {
    const cursor = decodeCursor(query.cursor);
    const myCare = this.clients.inMyCareCondition(actor, conversations.clientId);
    const rows = await this.db
      .tx()
      .select({
        id: conversations.id,
        clientId: conversations.clientId,
        lastAt: isoUs(conversations.lastMessageAt),
        lastBy: conversations.lastMessageBy,
        lastReadAt: isoUs(conversationParticipants.lastReadAt),
        inMyCare: sql<boolean>`${myCare}`,
      })
      .from(conversations)
      .leftJoin(
        conversationParticipants,
        and(
          eq(conversationParticipants.organizationId, conversations.organizationId),
          eq(conversationParticipants.conversationId, conversations.id),
          eq(conversationParticipants.userId, actor.userId),
        ),
      )
      .where(
        and(
          eq(conversations.organizationId, actor.orgId),
          sql`${conversations.lastMessageAt} IS NOT NULL`,
          this.clients.accessibleClientCondition(actor, conversations.clientId),
          query.mine ? myCare : undefined,
          cursor ? sql`(${conversations.lastMessageAt}, ${conversations.id}) < (${cursor[0]}::timestamptz, ${cursor[1]}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(conversations.lastMessageAt), desc(conversations.id))
      .limit(query.limit + 1);
    const pageRows = rows.slice(0, query.limit);
    if (!pageRows.length) return { items: [], nextCursor: null };

    // El último mensaje de cada chat de la página, en una consulta.
    const last = await this.db.tx().execute<{ conversation_id: string; body: string | null; sender_user_id: string }>(sql`
      SELECT k.cid AS conversation_id, m.body, m.sender_user_id
        FROM unnest(${`{${pageRows.map((r) => r.id).join(',')}}`}::uuid[], ${`{${pageRows.map((r) => `"${r.lastAt}"`).join(',')}}`}::timestamptz[]) AS k(cid, at)
        CROSS JOIN LATERAL (
          SELECT m.body, m.sender_user_id FROM ${messages} m
           WHERE m.organization_id = ${actor.orgId} AND m.conversation_id = k.cid AND m.created_at = k.at
           ORDER BY m.id DESC LIMIT 1) m`);
    const lastBy = new Map(last.rows.map((r) => [r.conversation_id, r]));
    const labels = await this.clients.labelsByClient(
      actor.orgId,
      pageRows.map((r) => r.clientId),
    );
    const items = pageRows.map((r): ConversationSummary => {
      const label = labels.get(r.clientId);
      const msg = lastBy.get(r.id);
      return {
        clientId: r.clientId,
        clientName: label?.name ?? 'Cliente',
        clientCode: label?.code ?? null,
        lastMessageAt: r.lastAt,
        preview: messagePreview(msg?.body ?? ''),
        lastFromClient: !!label?.userId && msg?.sender_user_id === label.userId,
        unread: r.inMyCare && r.lastBy !== actor.userId && (r.lastReadAt === null || r.lastReadAt < r.lastAt),
        inMyCare: r.inMyCare,
      };
    });
    const tail = pageRows[pageRows.length - 1]!;
    return { items, nextCursor: rows.length > query.limit ? encodeCursor(tail.lastAt, tail.id) : null };
  }

  /** Chats sin leer de los clientes que atiende el actor, hasta MESSAGE_RULES.unreadCap + 1. */
  async teamUnread(actor: Actor): Promise<number> {
    const myCare = this.clients.inMyCareCondition(actor, conversations.clientId);
    const res = await this.db.tx().execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM (
        SELECT 1 FROM ${conversations}
          LEFT JOIN ${conversationParticipants} p
            ON p.organization_id = ${conversations.organizationId} AND p.conversation_id = ${conversations.id} AND p.user_id = ${actor.userId}
         WHERE ${conversations.organizationId} = ${actor.orgId}
           AND ${conversations.lastMessageAt} IS NOT NULL
           AND ${conversations.lastMessageBy} IS DISTINCT FROM ${actor.userId}
           AND (p.last_read_at IS NULL OR p.last_read_at < ${conversations.lastMessageAt})
           AND ${myCare}
         LIMIT ${MESSAGE_RULES.unreadCap + 1}) t`);
    return res.rows[0]?.n ?? 0;
  }

  // ---------------------------------------------------------------------------
  // Portal
  // ---------------------------------------------------------------------------

  private portalSide(actor: Actor): Side {
    if (!actor.clientId) throw ApiError.forbidden('Solo para clientes.');
    return { actor, clientId: actor.clientId, role: 'client' };
  }

  portalMessages(actor: Actor, query: MessagesQuery): Promise<MessagePage> {
    return this.page(this.portalSide(actor), query);
  }

  async portalSend(actor: Actor, body: string): Promise<ChatMessage> {
    const side = this.portalSide(actor);
    const label = (await this.clients.labelsByClient(actor.orgId, [side.clientId])).get(side.clientId);
    return this.send(side, body, label?.name ?? 'tu cliente');
  }

  portalMarkRead(actor: Actor, upTo: string | undefined): Promise<void> {
    return this.markRead(this.portalSide(actor), upTo);
  }

  /** Mensajes del equipo que el cliente no ha leído, hasta MESSAGE_RULES.unreadCap + 1. */
  async portalUnread(actor: Actor): Promise<number> {
    const side = this.portalSide(actor);
    const conv = await this.findConversation(actor.orgId, side.clientId);
    if (!conv?.lastMessageAt) return 0;
    const res = await this.db.tx().execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM (
        SELECT 1 FROM ${messages} m
         WHERE m.organization_id = ${actor.orgId} AND m.conversation_id = ${conv.id}
           AND m.sender_user_id <> ${actor.userId}
           AND m.created_at > COALESCE((SELECT p.last_read_at FROM ${conversationParticipants} p
                                         WHERE p.organization_id = ${actor.orgId} AND p.conversation_id = ${conv.id}
                                           AND p.user_id = ${actor.userId}), '-infinity')
         LIMIT ${MESSAGE_RULES.unreadCap + 1}) t`);
    return res.rows[0]?.n ?? 0;
  }

  // ---------------------------------------------------------------------------
  // Común
  // ---------------------------------------------------------------------------

  private async findConversation(orgId: string, clientId: string) {
    const [row] = await this.db
      .tx()
      .select()
      .from(conversations)
      .where(and(eq(conversations.organizationId, orgId), eq(conversations.clientId, clientId)))
      .limit(1);
    return row ?? null;
  }

  /** El chat del cliente, creado si no existe, bloqueado hasta el final de la transacción. */
  private async lockConversation(orgId: string, clientId: string) {
    await this.db.tx().insert(conversations).values({ organizationId: orgId, clientId }).onConflictDoNothing();
    const res = await this.db.tx().execute<{ id: string; last_message_at: string | null; last_message_by: string | null }>(sql`
      SELECT id, ${isoUs(sql`last_message_at`)} AS last_message_at, last_message_by
        FROM ${conversations}
       WHERE organization_id = ${orgId} AND client_id = ${clientId}
       FOR UPDATE`);
    return res.rows[0]!;
  }

  private async page(side: Side, query: MessagesQuery): Promise<MessagePage> {
    const { actor, clientId } = side;
    const before = decodeCursor(query.before);
    const after = decodeCursor(query.after);
    const conv = await this.findConversation(actor.orgId, clientId);
    if (!conv) return { items: [], hasMore: false, readByOtherSideAt: null };

    const size = after ? NEW_MESSAGES_MAX : MESSAGE_RULES.pageSize;
    const res = await this.db.tx().execute<MessageRow>(sql`
      SELECT m.id, ${isoUs(sql`m.created_at`)} AS created_at, m.sender_user_id, m.body, u.first_name, u.last_name
        FROM ${messages} m
        LEFT JOIN ${users} u ON u.id = m.sender_user_id
       WHERE m.organization_id = ${actor.orgId} AND m.conversation_id = ${conv.id} AND m.deleted_at IS NULL
         ${before ? sql`AND (m.created_at, m.id) < (${before[0]}::timestamptz, ${before[1]}::uuid)` : sql``}
         ${after ? sql`AND (m.created_at, m.id) > (${after[0]}::timestamptz, ${after[1]}::uuid)` : sql``}
       ORDER BY m.created_at ${after ? sql`ASC` : sql`DESC`}, m.id ${after ? sql`ASC` : sql`DESC`}
       LIMIT ${size + 1}`);
    const hasMore = res.rows.length > size;
    let rows = res.rows.slice(0, size);
    if (!after) rows = rows.reverse();

    const label = (await this.clients.labelsByClient(actor.orgId, [clientId])).get(clientId);
    const items = rows.map((r) => this.toMessage(r, actor.userId, label?.userId ?? null));

    const other = await this.db.tx().execute<{ at: string | null }>(sql`
      SELECT ${isoUs(sql`max(p.last_read_at)`)} AS at FROM ${conversationParticipants} p
       WHERE p.organization_id = ${actor.orgId} AND p.conversation_id = ${conv.id}
         AND p.role = ${side.role === 'client' ? 'professional' : 'client'}`);
    return { items, hasMore: after ? false : hasMore, readByOtherSideAt: other.rows[0]?.at ?? null };
  }

  private toMessage(r: MessageRow, me: string, clientUserId: string | null): ChatMessage {
    return {
      id: r.id,
      body: r.body ?? '',
      createdAt: r.created_at,
      senderUserId: r.sender_user_id,
      senderName: `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim() || 'Alguien del equipo',
      fromClient: clientUserId !== null && r.sender_user_id === clientUserId,
      mine: r.sender_user_id === me,
      cursor: encodeCursor(r.created_at, r.id),
    };
  }

  private async send(side: Side, body: string, clientName: string): Promise<ChatMessage> {
    const { actor, clientId } = side;
    const conv = await this.lockConversation(actor.orgId, clientId);
    const inserted = await this.db.tx().execute<{ id: string; created_at: string }>(sql`
      INSERT INTO ${messages} (organization_id, conversation_id, client_id, sender_user_id, body)
      VALUES (${actor.orgId}, ${conv.id}, ${clientId}, ${actor.userId}, ${body})
      RETURNING id, ${isoUs(sql`created_at`)} AS created_at`);
    const msg = inserted.rows[0]!;
    await this.db.tx().execute(sql`
      UPDATE ${conversations} SET last_message_at = ${msg.created_at}::timestamptz, last_message_by = ${actor.userId}, status = 'open'
       WHERE organization_id = ${actor.orgId} AND id = ${conv.id}`);
    await this.upsertRead(actor, conv.id, side.role, msg.created_at);

    // Avisar a quien estaba al día: si ya tenía algo sin leer, ya le llegó un aviso.
    const label = (await this.clients.labelsByClient(actor.orgId, [clientId])).get(clientId);
    const recipients =
      side.role === 'client'
        ? (await this.clients.careTeamUserIds(actor.orgId, clientId)).filter((u) => u !== actor.userId)
        : label?.userId
          ? [label.userId]
          : [];
    if (recipients.length) {
      const states = await this.db.tx().execute<{ user_id: string; last_read_at: string | null }>(sql`
        SELECT user_id, ${isoUs(sql`last_read_at`)} AS last_read_at FROM ${conversationParticipants}
         WHERE organization_id = ${actor.orgId} AND conversation_id = ${conv.id}
           AND user_id = ANY(${`{${recipients.join(',')}}`}::uuid[])`);
      const readAt = new Map(states.rows.map((s) => [s.user_id, s.last_read_at]));
      const senderName = side.role === 'client' ? clientName : await this.nameOf(actor.userId);
      for (const userId of recipients) {
        const read = readAt.get(userId) ?? null;
        const caughtUp = conv.last_message_at === null || conv.last_message_by === userId || (read !== null && read >= conv.last_message_at);
        if (!caughtUp) continue;
        await this.notifications.notify({
          orgId: actor.orgId,
          userId,
          clientId,
          category: 'messages',
          title: side.role === 'client' ? `Mensaje nuevo de ${clientName}` : `Mensaje nuevo de ${senderName}`,
          body: 'Abrí el chat para leerlo.',
          url: side.role === 'client' ? `/app/mensajes?cliente=${clientId}` : '/portal/mensajes',
        });
      }
    }
    return this.toMessage(
      { id: msg.id, created_at: msg.created_at, sender_user_id: actor.userId, body, ...(await this.nameParts(actor.userId)) },
      actor.userId,
      label?.userId ?? null,
    );
  }

  private async nameParts(userId: string): Promise<{ first_name: string | null; last_name: string | null }> {
    const [u] = await this.db.tx().select({ first_name: users.firstName, last_name: users.lastName }).from(users).where(eq(users.id, userId)).limit(1);
    return u ?? { first_name: null, last_name: null };
  }

  private async nameOf(userId: string): Promise<string> {
    const u = await this.nameParts(userId);
    return `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() || 'tu equipo';
  }

  private async upsertRead(actor: Actor, conversationId: string, role: Side['role'], at: string): Promise<void> {
    await this.db.tx().execute(sql`
      INSERT INTO ${conversationParticipants} (organization_id, conversation_id, user_id, role, last_read_at)
      VALUES (${actor.orgId}, ${conversationId}, ${actor.userId}, ${role}, ${at}::timestamptz)
      ON CONFLICT (organization_id, conversation_id, user_id)
      DO UPDATE SET last_read_at = GREATEST(${conversationParticipants.lastReadAt}, EXCLUDED.last_read_at)`);
  }

  /** Marca leído hasta el mensaje del cursor (o hasta el último del chat). */
  private async markRead(side: Side, upTo: string | undefined): Promise<void> {
    const { actor, clientId } = side;
    const conv = await this.findConversation(actor.orgId, clientId);
    if (!conv?.lastMessageAt) return;
    const cursor = decodeCursor(upTo);
    let at = cursor?.[0];
    if (!at) {
      const res = await this.db.tx().execute<{ at: string }>(sql`
        SELECT ${isoUs(sql`last_message_at`)} AS at FROM ${conversations} WHERE organization_id = ${actor.orgId} AND id = ${conv.id}`);
      at = res.rows[0]!.at;
    }
    // Nunca más allá del último mensaje del chat.
    await this.db.tx().execute(sql`
      INSERT INTO ${conversationParticipants} (organization_id, conversation_id, user_id, role, last_read_at)
      SELECT ${actor.orgId}, ${conv.id}, ${actor.userId}, ${side.role}, LEAST(${at}::timestamptz, c.last_message_at)
        FROM ${conversations} c WHERE c.organization_id = ${actor.orgId} AND c.id = ${conv.id}
      ON CONFLICT (organization_id, conversation_id, user_id)
      DO UPDATE SET last_read_at = GREATEST(${conversationParticipants.lastReadAt}, EXCLUDED.last_read_at)`);
  }

  // ---------------------------------------------------------------------------
  // Exportación de datos del titular
  // ---------------------------------------------------------------------------

  async exportData(orgId: string, clientId: string): Promise<ExportRow[]> {
    const conv = await this.findConversation(orgId, clientId);
    if (!conv) return [];
    const res = await this.db.tx().execute<{ fecha: string; de: string; texto: string | null }>(sql`
      SELECT ${isoUs(sql`m.created_at`)} AS fecha, btrim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS de, m.body AS texto
        FROM ${messages} m
        LEFT JOIN ${users} u ON u.id = m.sender_user_id
       WHERE m.organization_id = ${orgId} AND m.conversation_id = ${conv.id} AND m.deleted_at IS NULL
       ORDER BY m.created_at, m.id`);
    return res.rows;
  }
}
