import { HttpStatus, Injectable } from '@nestjs/common';
import { AnyColumn, and, asc, eq, inArray, isNull, ne, or, sql, SQL } from 'drizzle-orm';
import {
  CareTeamMember,
  ClientCreateInput,
  ClientDetail,
  ClientListQuery,
  ClientStatus,
  ClientSummary,
  ClientUpdateInput,
  ERROR_CODES,
  Page,
} from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { FieldCryptoService } from '../../common/crypto/field-crypto.service';
import { isUniqueViolation } from '../../common/http/db-errors';
import { DatabaseService } from '../../database/database.service';
import { ExportRow, forExport } from '../../database/export-rows';
import { clientCareTeam, clients, memberships, organizationSequences, users } from '../../database/schema';
import { AuditService } from '../audit/audit.service';
import { CustomFieldsService } from './custom-fields.service';

/** Quienes siguen en atención: ni dados de alta ni archivados. */
const IN_CARE_STATUSES = ['prospect', 'active', 'paused'] as const;

const summaryColumns = {
  id: clients.id,
  code: clients.code,
  firstName: clients.firstName,
  lastName: clients.lastName,
  email: clients.email,
  phone: clients.phone,
  status: clients.status,
  primaryMembershipId: clients.primaryMembershipId,
  userId: clients.userId,
};

interface SummaryRow {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  status: ClientStatus;
  primaryMembershipId: string | null;
  userId: string | null;
}

function toSummary(r: SummaryRow): ClientSummary {
  return {
    id: r.id,
    code: r.code,
    firstName: r.firstName,
    lastName: r.lastName,
    email: r.email ?? null,
    phone: r.phone ?? null,
    status: r.status,
    primaryMembershipId: r.primaryMembershipId ?? null,
    hasPortalAccess: !!r.userId,
  };
}

function encodeCursor(r: { lastName: string; firstName: string; id: string }): string {
  return Buffer.from(JSON.stringify([r.lastName, r.firstName, r.id])).toString('base64url');
}

function decodeCursor(cursor: string): [string, string, string] | null {
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'string')) return v as [string, string, string];
  } catch {
    // cursor dañado: se trata como inválido
  }
  return null;
}

const emailTaken = () =>
  new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Ya hay un cliente con ese correo.', { email: 'Ya hay un cliente con ese correo.' });

/**
 * Clientes (pacientes): perfil, equipo que los atiende y acceso al portal.
 * Quien no tiene el permiso clients.all solo ve y toca a los clientes que
 * atiende (profesional principal o parte de su equipo de atención). RLS
 * aísla por organización; este filtro es la regla de "mis clientes".
 */
@Injectable()
export class ClientsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly customFields: CustomFieldsService,
    private readonly audit: AuditService,
    private readonly crypto: FieldCryptoService,
  ) {}

  // ---------------------------------------------------------------------------
  // Acceso al portal (lo usa el módulo de autenticación)
  // ---------------------------------------------------------------------------

  /** Expediente del cliente con acceso al portal en esta organización (no archivado). */
  async findPortalClient(userId: string, orgId: string, clientId?: string | null): Promise<{ clientId: string } | null> {
    const conditions = [
      eq(clients.organizationId, orgId),
      eq(clients.userId, userId),
      isNull(clients.archivedAt),
      ne(clients.status, 'archived'),
    ];
    if (clientId) conditions.push(eq(clients.id, clientId));
    const [row] = await this.db
      .tx()
      .select({ clientId: clients.id })
      .from(clients)
      .where(and(...conditions))
      .limit(1);
    return row ?? null;
  }

  async findForInvitation(orgId: string, clientId: string): Promise<{ email: string | null; userId: string | null; firstName: string; lastName: string } | null> {
    const [row] = await this.db
      .tx()
      .select({ email: clients.email, userId: clients.userId, firstName: clients.firstName, lastName: clients.lastName })
      .from(clients)
      .where(and(eq(clients.organizationId, orgId), eq(clients.id, clientId), isNull(clients.archivedAt)))
      .limit(1);
    return row ?? null;
  }

  /** Liga la cuenta al expediente al aceptar la invitación al portal. */
  async linkPortalUser(orgId: string, clientId: string, userId: string): Promise<boolean> {
    try {
      const rows = await this.db
        .tx()
        .update(clients)
        .set({ userId })
        .where(and(eq(clients.organizationId, orgId), eq(clients.id, clientId), isNull(clients.userId), isNull(clients.archivedAt)))
        .returning({ id: clients.id });
      return rows.length > 0;
    } catch (err) {
      if (isUniqueViolation(err)) return false;
      throw err;
    }
  }

  // ---------------------------------------------------------------------------
  // Alcance: "mis clientes"
  // ---------------------------------------------------------------------------

  private scope(actor: Actor): SQL | undefined {
    if (actor.permissions.has('clients.all')) return undefined;
    const me = actor.membershipId ?? '00000000-0000-0000-0000-000000000000';
    return or(
      eq(clients.primaryMembershipId, me),
      sql`EXISTS (SELECT 1 FROM ${clientCareTeam} ct
                   WHERE ct.organization_id = ${clients.organizationId} AND ct.client_id = ${clients.id}
                     AND ct.membership_id = ${me} AND ct.ended_at IS NULL)`,
    );
  }

  /**
   * Condición para listas de otros módulos que cruzan clientes (por ejemplo,
   * lo que hay por revisar): la fila es de un cliente que el actor puede ver.
   * Recibe la columna client_id de la tabla del otro módulo.
   */
  accessibleClientCondition(actor: Actor, clientIdColumn: AnyColumn): SQL | undefined {
    const scope = this.scope(actor);
    if (!scope) return undefined;
    return sql`EXISTS (SELECT 1 FROM ${clients}
                        WHERE ${clients.organizationId} = ${actor.orgId} AND ${clients.id} = ${clientIdColumn} AND ${scope})`;
  }

  /**
   * Como `accessibleClientCondition`, pero deja fuera a los archivados. Para
   * lo que hay por atender (cuestionarios por revisar, cifras del Inicio).
   */
  visibleClientCondition(actor: Actor, clientIdColumn: AnyColumn): SQL {
    const scope = this.scope(actor);
    return sql`EXISTS (SELECT 1 FROM ${clients}
                        WHERE ${clients.organizationId} = ${actor.orgId} AND ${clients.id} = ${clientIdColumn}
                          AND ${clients.status} <> 'archived'${scope ? sql` AND ${scope}` : sql``})`;
  }

  /** Condición: cliente visible para el actor y en atención (prospecto, activo o en pausa). */
  inCareClientCondition(actor: Actor, clientIdColumn: AnyColumn): SQL {
    const scope = this.scope(actor);
    return sql`EXISTS (SELECT 1 FROM ${clients}
                        WHERE ${clients.organizationId} = ${actor.orgId} AND ${clients.id} = ${clientIdColumn}
                          AND ${inArray(clients.status, [...IN_CARE_STATUSES])}${scope ? sql` AND ${scope}` : sql``})`;
  }

  /** Cuántos clientes en atención ve el actor, con tope (para el Inicio). */
  async countInCare(actor: Actor, cap: number): Promise<{ count: number; more: boolean }> {
    const result = await this.db.tx().execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM (
        SELECT 1 FROM ${clients}
         WHERE ${and(eq(clients.organizationId, actor.orgId), inArray(clients.status, [...IN_CARE_STATUSES]), this.scope(actor))}
         LIMIT ${cap + 1}) t`);
    const n = result.rows[0]?.n ?? 0;
    return { count: Math.min(n, cap), more: n > cap };
  }

  /**
   * Condición: el cliente de la fila lo atiende el actor (profesional
   * principal o equipo de atención vigente), aunque pueda ver a todos.
   * Recibe la columna client_id de la tabla del otro módulo.
   */
  inMyCareCondition(actor: Actor, clientIdColumn: AnyColumn): SQL {
    const me = actor.membershipId ?? '00000000-0000-0000-0000-000000000000';
    return sql`(EXISTS (SELECT 1 FROM ${clients} c
                         WHERE c.organization_id = ${actor.orgId} AND c.id = ${clientIdColumn} AND c.primary_membership_id = ${me})
             OR EXISTS (SELECT 1 FROM ${clientCareTeam} ct
                         WHERE ct.organization_id = ${actor.orgId} AND ct.client_id = ${clientIdColumn}
                           AND ct.membership_id = ${me} AND ct.ended_at IS NULL))`;
  }

  /** Nombre, número de expediente y cuenta del portal de varios clientes (quien llama ya verificó el acceso). */
  async labelsByClient(orgId: string, clientIds: readonly string[]): Promise<Map<string, { name: string; code: string; userId: string | null; archived: boolean }>> {
    const ids = [...new Set(clientIds)];
    if (!ids.length) return new Map();
    const rows = await this.db
      .tx()
      .select({ id: clients.id, firstName: clients.firstName, lastName: clients.lastName, code: clients.code, userId: clients.userId, archivedAt: clients.archivedAt })
      .from(clients)
      .where(and(eq(clients.organizationId, orgId), inArray(clients.id, ids)));
    return new Map(rows.map((r) => [r.id, { name: `${r.firstName} ${r.lastName}`.trim(), code: r.code, userId: r.userId, archived: !!r.archivedAt }]));
  }

  /**
   * Para los avisos: nombre, estado y cuenta del portal de varios clientes, en
   * una consulta. Uso interno (recordatorios y trabajador).
   */
  async portalTargets(orgId: string, clientIds: readonly string[]): Promise<Map<string, { name: string; status: string; userId: string | null }>> {
    const ids = [...new Set(clientIds)];
    if (!ids.length) return new Map();
    const rows = await this.db
      .tx()
      .select({ id: clients.id, firstName: clients.firstName, lastName: clients.lastName, status: clients.status, userId: clients.userId })
      .from(clients)
      .where(and(eq(clients.organizationId, orgId), inArray(clients.id, ids)));
    return new Map(rows.map((r) => [r.id, { name: `${r.firstName} ${r.lastName}`.trim(), status: r.status, userId: r.userId }]));
  }

  /** Cuentas del profesional principal y del equipo que atiende al cliente (activas). Uso interno, para avisos. */
  async careTeamUserIds(orgId: string, clientId: string): Promise<string[]> {
    const rows = await this.db.tx().execute<{ user_id: string }>(sql`
      SELECT DISTINCT m.user_id
        FROM ${memberships} m
       WHERE m.organization_id = ${orgId} AND m.status = 'active'
         AND (m.id = (SELECT c.primary_membership_id FROM ${clients} c WHERE c.organization_id = ${orgId} AND c.id = ${clientId})
              OR m.id IN (SELECT t.membership_id FROM ${clientCareTeam} t WHERE t.organization_id = ${orgId} AND t.client_id = ${clientId}))`);
    return rows.rows.map((r) => r.user_id);
  }

  /** Nombres de varios clientes en una consulta (quien llama ya verificó el acceso). */
  async namesByClient(orgId: string, clientIds: readonly string[]): Promise<Map<string, string>> {
    const ids = [...new Set(clientIds)];
    if (!ids.length) return new Map();
    const rows = await this.db
      .tx()
      .select({ id: clients.id, firstName: clients.firstName, lastName: clients.lastName })
      .from(clients)
      .where(and(eq(clients.organizationId, orgId), inArray(clients.id, ids)));
    return new Map(rows.map((r) => [r.id, `${r.firstName} ${r.lastName}`.trim()]));
  }

  /** Nombre de un cliente (quien llama ya verificó el acceso). */
  async nameOf(orgId: string, clientId: string): Promise<{ id: string; firstName: string; lastName: string }> {
    const [row] = await this.db
      .tx()
      .select({ id: clients.id, firstName: clients.firstName, lastName: clients.lastName })
      .from(clients)
      .where(and(eq(clients.organizationId, orgId), eq(clients.id, clientId)))
      .limit(1);
    if (!row) throw ApiError.notFound('No encontramos ese cliente.');
    return row;
  }

  /** Sexo y fecha de nacimiento, lo único del perfil que usa la IA (quien llama ya verificó el acceso). */
  async profileForAi(orgId: string, clientId: string): Promise<{ sex: 'female' | 'male' | null; birthDate: string | null }> {
    const [row] = await this.db
      .tx()
      .select({ sex: clients.sex, birthDate: clients.birthDate })
      .from(clients)
      .where(and(eq(clients.organizationId, orgId), eq(clients.id, clientId)))
      .limit(1);
    if (!row) throw ApiError.notFound('No encontramos ese cliente.');
    return { sex: row.sex ?? null, birthDate: row.birthDate ?? null };
  }

  /** El cliente, si el actor puede verlo. 404 si no existe o no es suyo (no se distingue). */
  private async getRow(actor: Actor, clientId: string) {
    const [row] = await this.db
      .tx()
      .select()
      .from(clients)
      .where(and(eq(clients.organizationId, actor.orgId), eq(clients.id, clientId), this.scope(actor)))
      .limit(1);
    if (!row) throw ApiError.notFound('No encontramos ese cliente.');
    return row;
  }

  /**
   * Verifica que el actor puede ver al cliente (lo usan otros módulos).
   * Con writable, además exige que no esté archivado.
   */
  async assertAccess(actor: Actor, clientId: string, opts: { writable?: boolean } = {}): Promise<void> {
    const row = await this.getRow(actor, clientId);
    if (opts.writable && row.archivedAt) {
      throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'El cliente está archivado. Restauralo para editar su expediente.');
    }
  }

  /** Datos que usan las fórmulas (sexo y fecha de nacimiento), con la misma verificación de acceso. */
  async formulaProfile(actor: Actor, clientId: string, opts: { writable?: boolean } = {}): Promise<{ sex: 'female' | 'male' | null; birthDate: string | null }> {
    const row = await this.getRow(actor, clientId);
    if (opts.writable && row.archivedAt) {
      throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'El cliente está archivado. Restauralo para editar su expediente.');
    }
    return { sex: row.sex ?? null, birthDate: row.birthDate ?? null };
  }

  // ---------------------------------------------------------------------------
  // Lista
  // ---------------------------------------------------------------------------

  /**
   * `extra` agrega la condición de otro módulo (recibe la columna del id del
   * cliente) y puede dejar solo a quienes siguen en atención.
   */
  async list(actor: Actor, query: ClientListQuery, extra: { where?: (clientId: AnyColumn) => SQL | undefined; inCareOnly?: boolean } = {}): Promise<Page<ClientSummary>> {
    const conditions: (SQL | undefined)[] = [eq(clients.organizationId, actor.orgId), this.scope(actor), extra.where?.(clients.id)];
    if (extra.inCareOnly) conditions.push(ne(clients.status, 'discharged'));
    if (query.status === 'current') conditions.push(inArray(clients.status, ['prospect', 'active', 'paused', 'discharged']));
    else if (query.status !== 'all') conditions.push(eq(clients.status, query.status as ClientStatus));
    if (query.mine && actor.membershipId) conditions.push(eq(clients.primaryMembershipId, actor.membershipId));
    if (query.q) {
      // search_text tiene nombre, apellidos, número y correo sin tildes; usa el índice de trigramas.
      const escaped = query.q.replace(/[\\%_]/g, (c) => `\\${c}`);
      conditions.push(sql`${clients.searchText} LIKE '%' || app.normalize_text(${escaped}) || '%'`);
    }
    if (query.cursor) {
      const c = decodeCursor(query.cursor);
      if (!c) throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'La página pedida no es válida.');
      conditions.push(sql`(${clients.lastName} COLLATE "es-x-icu", ${clients.firstName} COLLATE "es-x-icu", ${clients.id}) > (${c[0]}, ${c[1]}, ${c[2]}::uuid)`);
    }
    const rows = await this.db
      .tx()
      .select(summaryColumns)
      .from(clients)
      .where(and(...conditions))
      .orderBy(sql`${clients.lastName} COLLATE "es-x-icu"`, sql`${clients.firstName} COLLATE "es-x-icu"`, asc(clients.id))
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    return { items: page.map(toSummary), nextCursor: rows.length > query.limit && last ? encodeCursor(last) : null };
  }

  // ---------------------------------------------------------------------------
  // Detalle
  // ---------------------------------------------------------------------------

  /** Exportación (módulo privacy): datos del cliente con la cédula descifrada y su equipo de atención. */
  async exportData(orgId: string, clientId: string): Promise<{ cliente: ExportRow; equipo: CareTeamMember[] }> {
    const [row] = await this.db
      .tx()
      .select()
      .from(clients)
      .where(and(eq(clients.organizationId, orgId), eq(clients.id, clientId)));
    if (!row) throw ApiError.notFound('No encontramos ese cliente.');
    const [cliente] = forExport([row], ['nationalIdEnc', 'nationalIdHash', 'userId', 'searchText']);
    cliente!.nationalId = row.nationalIdEnc ? this.crypto.decrypt(row.nationalIdEnc) : null;
    return { cliente: cliente!, equipo: await this.careTeam(orgId, clientId) };
  }

  async careTeam(orgId: string, clientId: string): Promise<CareTeamMember[]> {
    const rows = await this.db
      .tx()
      .select({
        membershipId: clientCareTeam.membershipId,
        role: clientCareTeam.role,
        specialtyCode: memberships.specialtyCode,
        firstName: users.firstName,
        lastName: users.lastName,
      })
      .from(clientCareTeam)
      .innerJoin(memberships, and(eq(memberships.organizationId, clientCareTeam.organizationId), eq(memberships.id, clientCareTeam.membershipId)))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(clientCareTeam.organizationId, orgId), eq(clientCareTeam.clientId, clientId), isNull(clientCareTeam.endedAt)))
      .orderBy(asc(clientCareTeam.role), asc(users.firstName));
    return rows.map((r) => ({ ...r, specialtyCode: r.specialtyCode ?? null }));
  }

  async get(actor: Actor, clientId: string, meta?: { ip?: string; userAgent?: string; requestId?: string }): Promise<ClientDetail> {
    const row = await this.getRow(actor, clientId);
    await this.audit.record({
      organizationId: actor.orgId,
      actorUserId: actor.userId,
      action: 'read',
      entityType: 'clients',
      entityId: clientId,
      clientId,
      ip: meta?.ip,
      userAgent: meta?.userAgent,
      requestId: meta?.requestId,
    });
    return this.toDetail(row, await this.careTeam(actor.orgId, clientId));
  }

  private toDetail(row: typeof clients.$inferSelect, careTeam: CareTeamMember[]): ClientDetail {
    return {
      ...toSummary(row),
      birthDate: row.birthDate ?? null,
      sex: row.sex ?? null,
      genderIdentity: row.genderIdentity ?? null,
      nationalId: row.nationalIdEnc ? this.crypto.decrypt(row.nationalIdEnc) : null,
      city: row.city ?? null,
      occupation: row.occupation ?? null,
      emergencyContact: (row.emergencyContact as ClientDetail['emergencyContact']) ?? null,
      tags: row.tags,
      customFields: row.customFields,
      careTeam,
      createdAt: row.createdAt.toISOString(),
      archivedAt: row.archivedAt?.toISOString() ?? null,
    };
  }

  // ---------------------------------------------------------------------------
  // Alta y cambios
  // ---------------------------------------------------------------------------

  /** Siguiente número de expediente de la organización (consecutivo, sin huecos visibles por carreras). */
  private async nextCode(orgId: string): Promise<string> {
    const [row] = await this.db
      .tx()
      .insert(organizationSequences)
      .values({ organizationId: orgId, name: 'client_code', nextValue: 1 })
      .onConflictDoUpdate({
        target: [organizationSequences.organizationId, organizationSequences.name],
        set: { nextValue: sql`${organizationSequences.nextValue} + 1` },
      })
      .returning({ value: organizationSequences.nextValue });
    return String(row!.value).padStart(5, '0');
  }

  /** El profesional principal debe ser un miembro invitado o activo de la organización. */
  private async assertAssignable(orgId: string, membershipId: string): Promise<void> {
    const [m] = await this.db
      .tx()
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.organizationId, orgId), eq(memberships.id, membershipId), ne(memberships.status, 'disabled')))
      .limit(1);
    if (!m) {
      throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Revisá los datos marcados.', {
        primaryMembershipId: 'Esa persona no está activa en el equipo.',
      });
    }
  }

  private async setPrimaryOnCareTeam(orgId: string, clientId: string, membershipId: string | null): Promise<void> {
    const tx = this.db.tx();
    await tx
      .update(clientCareTeam)
      .set({ role: 'support' })
      .where(and(eq(clientCareTeam.organizationId, orgId), eq(clientCareTeam.clientId, clientId), eq(clientCareTeam.role, 'primary')));
    if (!membershipId) return;
    await tx
      .insert(clientCareTeam)
      .values({ organizationId: orgId, clientId, membershipId, role: 'primary' })
      .onConflictDoUpdate({
        target: [clientCareTeam.organizationId, clientCareTeam.clientId, clientCareTeam.membershipId],
        set: { role: 'primary', endedAt: null },
      });
  }

  private cleanCustomFields(orgId: string, values: Record<string, unknown> | undefined, existing?: Record<string, unknown>) {
    return this.customFields.clean(orgId, 'client', values, existing);
  }

  /**
   * Cifra la cédula y revisa que no la tenga otro cliente de la organización.
   * La búsqueda usa la huella (HMAC), nunca el valor.
   */
  private async nationalIdColumns(orgId: string, value: string | null, exceptClientId?: string) {
    if (!value) return { nationalIdEnc: null, nationalIdHash: null };
    const hash = this.crypto.lookupHash(orgId, value);
    const conditions = [eq(clients.organizationId, orgId), eq(clients.nationalIdHash, hash)];
    if (exceptClientId) conditions.push(ne(clients.id, exceptClientId));
    const [dup] = await this.db.tx().select({ id: clients.id }).from(clients).where(and(...conditions)).limit(1);
    if (dup) {
      throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Ya hay un cliente con esa identificación en la organización.', {
        nationalId: 'Ya hay un cliente con esa identificación.',
      });
    }
    return { nationalIdEnc: this.crypto.encrypt(value), nationalIdHash: hash };
  }

  /** `origin.source` dice de dónde llegó el cliente (por ejemplo, una solicitud del sitio público). */
  async create(actor: Actor, input: ClientCreateInput, origin?: { source: 'public_site' }): Promise<ClientDetail> {
    const seesAll = actor.permissions.has('clients.all');
    // Sin clients.all, quien crea el cliente queda como su profesional principal (si no, dejaría de verlo).
    const primary = seesAll ? (input.primaryMembershipId ?? actor.membershipId ?? null) : actor.membershipId;
    if (primary) await this.assertAssignable(actor.orgId, primary);
    const customFields = await this.cleanCustomFields(actor.orgId, input.customFields);
    const nationalId = await this.nationalIdColumns(actor.orgId, input.nationalId ?? null);
    const code = await this.nextCode(actor.orgId);
    let id: string;
    try {
      const [row] = await this.db
        .tx()
        .transaction(async (sp) =>
          sp
            .insert(clients)
            .values({
              organizationId: actor.orgId,
              code,
              firstName: input.firstName,
              lastName: input.lastName,
              birthDate: input.birthDate ?? null,
              sex: input.sex ?? null,
              genderIdentity: input.genderIdentity ?? null,
              email: input.email ?? null,
              phone: input.phone ?? null,
              ...nationalId,
              city: input.city ?? null,
              occupation: input.occupation ?? null,
              emergencyContact: input.emergencyContact ?? null,
              status: input.status ?? 'active',
              source: origin?.source ?? 'manual',
              primaryMembershipId: primary,
              tags: input.tags ?? [],
              customFields,
              createdBy: actor.userId,
              updatedBy: actor.userId,
            })
            .returning({ id: clients.id }),
        );
      id = row!.id;
    } catch (err) {
      if (isUniqueViolation(err, 'clients_email_uq')) throw emailTaken();
      throw err;
    }
    await this.setPrimaryOnCareTeam(actor.orgId, id, primary);
    return this.toDetail(await this.getRow(actor, id), await this.careTeam(actor.orgId, id));
  }

  async update(actor: Actor, clientId: string, input: ClientUpdateInput): Promise<ClientDetail> {
    const row = await this.getRow(actor, clientId);
    if (row.archivedAt) throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'El cliente está archivado. Restauralo para editarlo.');
    const changingPrimary = input.primaryMembershipId !== undefined && input.primaryMembershipId !== row.primaryMembershipId;
    if (changingPrimary) {
      if (!actor.permissions.has('clients.all')) throw ApiError.forbidden('Solo quien ve a todos los clientes puede cambiar el profesional principal.');
      if (input.primaryMembershipId) await this.assertAssignable(actor.orgId, input.primaryMembershipId);
    }
    if (input.email !== undefined && input.email !== row.email && row.userId) {
      throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Este cliente ya entra a su portal con ese correo; no se puede cambiar aquí.', {
        email: 'El cliente ya tiene acceso con este correo.',
      });
    }
    const customFields = input.customFields !== undefined ? await this.cleanCustomFields(actor.orgId, input.customFields, row.customFields) : undefined;

    const set: Partial<typeof clients.$inferInsert> = { updatedBy: actor.userId };
    const simple = ['firstName', 'lastName', 'birthDate', 'sex', 'genderIdentity', 'email', 'phone', 'city', 'occupation', 'emergencyContact', 'status', 'tags'] as const;
    for (const key of simple) {
      if (input[key] !== undefined) (set as Record<string, unknown>)[key] = input[key];
    }
    if (changingPrimary) set.primaryMembershipId = input.primaryMembershipId ?? null;
    if (customFields) set.customFields = customFields;
    if (input.nationalId !== undefined) Object.assign(set, await this.nationalIdColumns(actor.orgId, input.nationalId, clientId));
    try {
      await this.db
        .tx()
        .transaction(async (sp) => sp.update(clients).set(set).where(and(eq(clients.organizationId, actor.orgId), eq(clients.id, clientId))));
    } catch (err) {
      if (isUniqueViolation(err, 'clients_email_uq')) throw emailTaken();
      throw err;
    }
    if (changingPrimary) await this.setPrimaryOnCareTeam(actor.orgId, clientId, input.primaryMembershipId ?? null);
    return this.toDetail(await this.getRow(actor, clientId), await this.careTeam(actor.orgId, clientId));
  }

  /**
   * Un prospecto pasa a activo con su primera consulta (D154). Quien llama ya
   * verificó que puede escribir en el expediente.
   */
  async activateProspect(actor: Actor, clientId: string): Promise<void> {
    await this.db
      .tx()
      .update(clients)
      .set({ status: 'active', updatedBy: actor.userId })
      .where(and(eq(clients.organizationId, actor.orgId), eq(clients.id, clientId), eq(clients.status, 'prospect')));
  }

  /** Archivar: nunca se borra. Deja de contar para el límite y pierde el acceso al portal. */
  async archive(actor: Actor, clientId: string): Promise<ClientDetail> {
    const row = await this.getRow(actor, clientId);
    if (!row.archivedAt) {
      await this.db
        .tx()
        .update(clients)
        .set({ status: 'archived', archivedAt: sql`now()`, updatedBy: actor.userId })
        .where(and(eq(clients.organizationId, actor.orgId), eq(clients.id, clientId)));
    }
    return this.toDetail(await this.getRow(actor, clientId), await this.careTeam(actor.orgId, clientId));
  }

  async restore(actor: Actor, clientId: string): Promise<ClientDetail> {
    const row = await this.getRow(actor, clientId);
    if (row.archivedAt) {
      try {
        await this.db
          .tx()
          .transaction(async (sp) =>
            sp
              .update(clients)
              .set({ status: 'active', archivedAt: null, updatedBy: actor.userId })
              .where(and(eq(clients.organizationId, actor.orgId), eq(clients.id, clientId))),
          );
      } catch (err) {
        if (isUniqueViolation(err, 'clients_email_uq')) {
          throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Otro cliente activo usa ese correo. Cambiale el correo a uno de los dos.');
        }
        throw err;
      }
    }
    return this.toDetail(await this.getRow(actor, clientId), await this.careTeam(actor.orgId, clientId));
  }

  // ---------------------------------------------------------------------------
  // Equipo de atención
  // ---------------------------------------------------------------------------

  async addToCareTeam(actor: Actor, clientId: string, membershipId: string): Promise<CareTeamMember[]> {
    await this.getRow(actor, clientId);
    await this.assertAssignable(actor.orgId, membershipId);
    const [m] = await this.db
      .tx()
      .select({ specialtyCode: memberships.specialtyCode })
      .from(memberships)
      .where(and(eq(memberships.organizationId, actor.orgId), eq(memberships.id, membershipId)))
      .limit(1);
    await this.db
      .tx()
      .insert(clientCareTeam)
      .values({ organizationId: actor.orgId, clientId, membershipId, role: 'support', specialtyCode: m?.specialtyCode ?? null })
      .onConflictDoUpdate({
        target: [clientCareTeam.organizationId, clientCareTeam.clientId, clientCareTeam.membershipId],
        set: { endedAt: null, assignedAt: sql`now()` },
      });
    return this.careTeam(actor.orgId, clientId);
  }

  async removeFromCareTeam(actor: Actor, clientId: string, membershipId: string): Promise<CareTeamMember[]> {
    const row = await this.getRow(actor, clientId);
    if (row.primaryMembershipId === membershipId) {
      throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Es el profesional principal. Asigná otro principal antes de quitarlo.');
    }
    await this.db
      .tx()
      .update(clientCareTeam)
      .set({ endedAt: sql`now()` })
      .where(and(eq(clientCareTeam.organizationId, actor.orgId), eq(clientCareTeam.clientId, clientId), eq(clientCareTeam.membershipId, membershipId)));
    return this.careTeam(actor.orgId, clientId);
  }

  /** Un cliente como en la lista, con la verificación de acceso y sin registrar lectura del expediente. */
  async summaryOf(actor: Actor, clientId: string): Promise<ClientSummary> {
    return toSummary(await this.getRow(actor, clientId));
  }
}
