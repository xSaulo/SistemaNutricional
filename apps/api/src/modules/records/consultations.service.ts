import { HttpStatus, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { Consultation, ConsultationInput, ConsultationListQuery, ConsultationUpdate, ERROR_CODES, Page } from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { DatabaseService } from '../../database/database.service';
import { consultations } from '../../database/schema';
import { ClientsService } from '../clients/clients.service';
import { CustomFieldsService } from '../clients/custom-fields.service';
import { IamService } from '../iam/iam.service';

type Row = typeof consultations.$inferSelect;

function encodeCursor(r: Row): string {
  return Buffer.from(JSON.stringify([r.occurredAt.toISOString(), r.id])).toString('base64url');
}

function decodeCursor(cursor: string): [string, string] | null {
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'string' && !Number.isNaN(Date.parse(v[0]))) {
      return v as [string, string];
    }
  } catch {
    // cursor dañado
  }
  return null;
}

const EDITABLE = ['consultationType', 'durationMin', 'reason', 'notes', 'assessment', 'planNotes', 'nextVisitOn'] as const;

/**
 * Historial de consultas del cliente, de la más reciente a la más vieja.
 * Una consulta cerrada ya no se edita. El cliente no ve estas notas.
 */
@Injectable()
export class ConsultationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly customFields: CustomFieldsService,
    private readonly iam: IamService,
  ) {}

  private async toDtos(orgId: string, rows: Row[]): Promise<Consultation[]> {
    const names = await this.iam.namesByMembership(orgId, rows.map((r) => r.membershipId));
    return rows.map((r) => ({
      id: r.id,
      consultationType: r.consultationType as Consultation['consultationType'],
      occurredAt: r.occurredAt.toISOString(),
      durationMin: r.durationMin ?? null,
      reason: r.reason ?? null,
      notes: r.notes ?? null,
      assessment: r.assessment ?? null,
      planNotes: r.planNotes ?? null,
      nextVisitOn: r.nextVisitOn ?? null,
      customFields: r.customFields,
      membershipId: r.membershipId,
      professionalName: names.get(r.membershipId) ?? 'Profesional',
      closedAt: r.closedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async list(actor: Actor, clientId: string, query: ConsultationListQuery): Promise<Page<Consultation>> {
    await this.clients.assertAccess(actor, clientId);
    const conditions = [eq(consultations.organizationId, actor.orgId), eq(consultations.clientId, clientId)];
    if (query.cursor) {
      const c = decodeCursor(query.cursor);
      if (!c) throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'La página pedida no es válida.');
      conditions.push(sql`(${consultations.occurredAt}, ${consultations.id}) < (${c[0]}::timestamptz, ${c[1]}::uuid)`);
    }
    const rows = await this.db
      .tx()
      .select()
      .from(consultations)
      .where(and(...conditions))
      .orderBy(desc(consultations.occurredAt), desc(consultations.id))
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    return { items: await this.toDtos(actor.orgId, page), nextCursor: rows.length > query.limit && last ? encodeCursor(last) : null };
  }

  private async row(orgId: string, clientId: string, id: string): Promise<Row> {
    const [row] = await this.db
      .tx()
      .select()
      .from(consultations)
      .where(and(eq(consultations.organizationId, orgId), eq(consultations.clientId, clientId), eq(consultations.id, id)))
      .limit(1);
    if (!row) throw ApiError.notFound('No encontramos esa consulta.');
    return row;
  }

  /** La consulta existe y es de ese cliente. Uso interno: quien llama ya verificó el acceso. */
  async belongsTo(orgId: string, clientId: string, id: string): Promise<boolean> {
    const [row] = await this.db
      .tx()
      .select({ id: consultations.id })
      .from(consultations)
      .where(and(eq(consultations.organizationId, orgId), eq(consultations.clientId, clientId), eq(consultations.id, id)))
      .limit(1);
    return !!row;
  }

  async get(actor: Actor, clientId: string, id: string): Promise<Consultation> {
    await this.clients.assertAccess(actor, clientId);
    const [dto] = await this.toDtos(actor.orgId, [await this.row(actor.orgId, clientId, id)]);
    return dto!;
  }

  async create(actor: Actor, clientId: string, input: ConsultationInput): Promise<Consultation> {
    if (!actor.membershipId) throw ApiError.forbidden();
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const customFields = await this.customFields.clean(actor.orgId, 'consultation', input.customFields);
    const specialty = await this.iam.findMembershipSpecialty(actor.orgId, actor.membershipId);
    const [row] = await this.db
      .tx()
      .insert(consultations)
      .values({
        organizationId: actor.orgId,
        clientId,
        membershipId: actor.membershipId,
        specialtyCode: specialty,
        consultationType: input.consultationType,
        occurredAt: new Date(input.occurredAt),
        durationMin: input.durationMin ?? null,
        reason: input.reason ?? null,
        notes: input.notes ?? null,
        assessment: input.assessment ?? null,
        planNotes: input.planNotes ?? null,
        nextVisitOn: input.nextVisitOn ?? null,
        customFields,
        createdBy: actor.userId,
      })
      .returning();
    // El prospecto arranca con su primera consulta (D154).
    await this.clients.activateProspect(actor, clientId);
    const [dto] = await this.toDtos(actor.orgId, [row!]);
    return dto!;
  }

  async update(actor: Actor, clientId: string, id: string, input: ConsultationUpdate): Promise<Consultation> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const current = await this.row(actor.orgId, clientId, id);
    if (current.closedAt) throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'La consulta está cerrada y ya no se puede editar.');
    const set: Partial<typeof consultations.$inferInsert> = {};
    for (const k of EDITABLE) if (input[k] !== undefined) (set as Record<string, unknown>)[k] = input[k];
    if (input.occurredAt !== undefined) set.occurredAt = new Date(input.occurredAt);
    if (input.customFields !== undefined) set.customFields = await this.customFields.clean(actor.orgId, 'consultation', input.customFields, current.customFields);
    if (Object.keys(set).length === 0) return this.get(actor, clientId, id);
    const [row] = await this.db
      .tx()
      .update(consultations)
      .set(set)
      .where(and(eq(consultations.organizationId, actor.orgId), eq(consultations.id, id)))
      .returning();
    const [dto] = await this.toDtos(actor.orgId, [row!]);
    return dto!;
  }

  /** Cerrar la consulta: queda como registro definitivo. */
  async close(actor: Actor, clientId: string, id: string): Promise<Consultation> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const current = await this.row(actor.orgId, clientId, id);
    if (!current.closedAt) {
      await this.db
        .tx()
        .update(consultations)
        .set({ closedAt: sql`now()` })
        .where(and(eq(consultations.organizationId, actor.orgId), eq(consultations.id, id)));
    }
    return this.get(actor, clientId, id);
  }

  /** Arranque (D144): cuántas consultas tiene cada cliente y la última. Uso interno. */
  async countsByClient(orgId: string, clientIds: readonly string[]): Promise<Map<string, { count: number; lastAt: string | null }>> {
    const out = new Map<string, { count: number; lastAt: string | null }>();
    if (!clientIds.length) return out;
    const rows = await this.db
      .tx()
      .select({ clientId: consultations.clientId, count: sql<number>`count(*)::int`, lastAt: sql<string>`max(${consultations.occurredAt})` })
      .from(consultations)
      .where(and(eq(consultations.organizationId, orgId), inArray(consultations.clientId, [...clientIds])))
      .groupBy(consultations.clientId);
    for (const r of rows) out.set(r.clientId, { count: r.count, lastAt: r.lastAt ? new Date(r.lastAt).toISOString() : null });
    return out;
  }
}
