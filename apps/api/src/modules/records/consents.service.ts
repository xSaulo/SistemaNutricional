import { HttpStatus, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import {
  ClientConsentState,
  ConsentDecision,
  ConsentDecisionInput,
  ConsentDocument,
  ConsentDocumentInput,
  ConsentDocumentUpdate,
  ConsentKind,
  ERROR_CODES,
  RECORD_CONSENT_KINDS,
} from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { isUniqueViolation } from '../../common/http/db-errors';
import { DatabaseService } from '../../database/database.service';
import { clientConsents, consentDocuments } from '../../database/schema';
import { ClientsService } from '../clients/clients.service';
import { IamService } from '../iam/iam.service';
import { DocumentsService, RequestMeta } from './documents.service';

type DocRow = typeof consentDocuments.$inferSelect;

function toDocument(r: DocRow): ConsentDocument {
  return {
    id: r.id,
    kind: r.kind as ConsentKind,
    version: r.version,
    title: r.title,
    bodyMd: r.bodyMd,
    effectiveFrom: r.effectiveFrom,
    publishedAt: r.publishedAt?.toISOString() ?? null,
    isPlatformTemplate: r.organizationId === null,
    createdAt: r.createdAt.toISOString(),
  };
}

/**
 * Consentimiento informado (Ley 8968). Cada organización escribe sus textos
 * por tipo; un texto publicado no se edita, se publica una versión nueva.
 * Cada decisión del cliente (otorgar o revocar) es una fila nueva; la vigente
 * es la más reciente de cada tipo.
 */
@Injectable()
export class ConsentsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly documents: DocumentsService,
    private readonly iam: IamService,
  ) {}

  // ---------------------------------------------------------------------------
  // Textos
  // ---------------------------------------------------------------------------

  /** Textos propios y plantillas de la plataforma. Los borradores solo los ve quien configura la organización. */
  async listDocuments(actor: Actor): Promise<ConsentDocument[]> {
    const withDrafts = actor.permissions.has('organization.manage');
    const rows = await this.db
      .tx()
      .select()
      .from(consentDocuments)
      .where(
        and(
          or(isNull(consentDocuments.organizationId), eq(consentDocuments.organizationId, actor.orgId)),
          withDrafts ? undefined : isNotNull(consentDocuments.publishedAt),
        ),
      )
      .orderBy(asc(consentDocuments.kind), desc(consentDocuments.version));
    return rows.map(toDocument);
  }

  private async ownDocument(orgId: string, id: string): Promise<DocRow> {
    const [row] = await this.db
      .tx()
      .select()
      .from(consentDocuments)
      .where(and(eq(consentDocuments.organizationId, orgId), eq(consentDocuments.id, id)))
      .limit(1);
    if (!row) throw ApiError.notFound('No encontramos ese texto de consentimiento.');
    return row;
  }

  async createDocument(actor: Actor, input: ConsentDocumentInput): Promise<ConsentDocument> {
    // Versión siguiente del tipo en esta organización. Dos altas a la vez chocan en la llave única.
    try {
      const [row] = await this.db
        .tx()
        .transaction(async (sp) =>
          sp
            .insert(consentDocuments)
            .values({
              organizationId: actor.orgId,
              kind: input.kind,
              version: sql`(SELECT coalesce(max(version), 0) + 1 FROM consent_documents
                             WHERE organization_id = ${actor.orgId} AND kind = ${input.kind})`,
              title: input.title,
              bodyMd: input.bodyMd,
              effectiveFrom: input.effectiveFrom,
            })
            .returning(),
        );
      return toDocument(row!);
    } catch (err) {
      if (isUniqueViolation(err)) throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Alguien más acaba de crear una versión. Probá de nuevo.');
      throw err;
    }
  }

  async updateDocument(actor: Actor, id: string, input: ConsentDocumentUpdate): Promise<ConsentDocument> {
    const doc = await this.ownDocument(actor.orgId, id);
    if (doc.publishedAt) {
      throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Este texto ya está publicado. Para cambiarlo, creá una versión nueva.');
    }
    const set: Partial<typeof consentDocuments.$inferInsert> = {};
    for (const k of ['title', 'bodyMd', 'effectiveFrom'] as const) if (input[k] !== undefined) set[k] = input[k];
    if (Object.keys(set).length === 0) return toDocument(doc);
    const [row] = await this.db
      .tx()
      .update(consentDocuments)
      .set(set)
      .where(and(eq(consentDocuments.organizationId, actor.orgId), eq(consentDocuments.id, id)))
      .returning();
    return toDocument(row!);
  }

  async publishDocument(actor: Actor, id: string): Promise<ConsentDocument> {
    const doc = await this.ownDocument(actor.orgId, id);
    if (doc.publishedAt) return toDocument(doc);
    const [row] = await this.db
      .tx()
      .update(consentDocuments)
      .set({ publishedAt: sql`now()` })
      .where(and(eq(consentDocuments.organizationId, actor.orgId), eq(consentDocuments.id, id)))
      .returning();
    return toDocument(row!);
  }

  // ---------------------------------------------------------------------------
  // Decisiones del cliente
  // ---------------------------------------------------------------------------

  async clientState(actor: Actor, clientId: string): Promise<ClientConsentState> {
    await this.clients.assertAccess(actor, clientId);
    const rows = await this.db
      .tx()
      .select({
        id: clientConsents.id,
        kind: clientConsents.kind,
        consentDocumentId: clientConsents.consentDocumentId,
        granted: clientConsents.granted,
        method: clientConsents.method,
        decidedAt: clientConsents.decidedAt,
        recordedBy: clientConsents.recordedBy,
        documentTitle: consentDocuments.title,
        documentVersion: consentDocuments.version,
      })
      .from(clientConsents)
      .innerJoin(consentDocuments, eq(consentDocuments.id, clientConsents.consentDocumentId))
      .where(and(eq(clientConsents.organizationId, actor.orgId), eq(clientConsents.clientId, clientId)))
      .orderBy(desc(clientConsents.decidedAt), desc(clientConsents.id))
      .limit(200);
    const names = await this.iam.namesByUser(actor.orgId, rows.map((r) => r.recordedBy));
    const history: ConsentDecision[] = rows.map((r) => ({
      id: r.id,
      kind: r.kind as ConsentKind,
      consentDocumentId: r.consentDocumentId,
      documentTitle: r.documentTitle,
      documentVersion: r.documentVersion,
      granted: r.granted,
      method: r.method as ConsentDecision['method'],
      decidedAt: r.decidedAt.toISOString(),
      recordedByName: r.recordedBy ? (names.get(r.recordedBy) ?? null) : null,
    }));
    const current: ClientConsentState['current'] = {};
    for (const d of history) if (!current[d.kind]) current[d.kind] = d;
    return { current, history };
  }

  async recordDecision(actor: Actor, clientId: string, input: ConsentDecisionInput, meta: RequestMeta): Promise<ClientConsentState> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const [doc] = await this.db
      .tx()
      .select()
      .from(consentDocuments)
      .where(
        and(
          eq(consentDocuments.id, input.consentDocumentId),
          or(isNull(consentDocuments.organizationId), eq(consentDocuments.organizationId, actor.orgId)),
        ),
      )
      .limit(1);
    if (!doc) throw ApiError.notFound('No encontramos ese texto de consentimiento.');
    if (!doc.publishedAt) {
      throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Ese texto todavía es un borrador. Publicalo antes de usarlo.');
    }
    // Una decisión por vez para cada cliente y tipo: así dos clics seguidos no dejan filas repetidas.
    await this.db.tx().execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`consent:${actor.orgId}:${clientId}:${doc.kind}`}, 0))`);
    const [last] = await this.db
      .tx()
      .select({ consentDocumentId: clientConsents.consentDocumentId, granted: clientConsents.granted })
      .from(clientConsents)
      .where(and(eq(clientConsents.organizationId, actor.orgId), eq(clientConsents.clientId, clientId), eq(clientConsents.kind, doc.kind)))
      .orderBy(desc(clientConsents.decidedAt), desc(clientConsents.id))
      .limit(1);
    if (last && last.consentDocumentId === doc.id && last.granted === input.granted) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        ERROR_CODES.CONFLICT,
        input.granted
          ? 'Esa autorización ya está registrada para esta versión del texto.'
          : 'Ya está registrado que no autoriza esta versión del texto.',
      );
    }
    const evidenceFileId = input.evidenceDocumentId ? await this.documents.fileIdOf(actor, clientId, input.evidenceDocumentId) : null;
    await this.db
      .tx()
      .insert(clientConsents)
      .values({
        organizationId: actor.orgId,
        clientId,
        consentDocumentId: doc.id,
        kind: doc.kind,
        granted: input.granted,
        method: input.method,
        recordedBy: actor.userId,
        ip: meta.ip ?? null,
        userAgent: meta.userAgent?.slice(0, 400) ?? null,
        evidenceFileId,
      });
    return this.clientState(actor, clientId);
  }

  /** ¿El cliente tiene vigente este consentimiento? (lo usarán fotos de progreso e IA). */
  async hasConsent(orgId: string, clientId: string, kind: ConsentKind): Promise<boolean> {
    const [row] = await this.db
      .tx()
      .select({ granted: clientConsents.granted })
      .from(clientConsents)
      .where(and(eq(clientConsents.organizationId, orgId), eq(clientConsents.clientId, clientId), eq(clientConsents.kind, kind)))
      .orderBy(desc(clientConsents.decidedAt), desc(clientConsents.id))
      .limit(1);
    return row?.granted ?? false;
  }

  /**
   * Arranque (D144): cuántos de los consentimientos del expediente tiene vigentes
   * cada cliente. Uso interno: quien llama ya verificó el acceso.
   */
  async recordConsentsGranted(orgId: string, clientIds: readonly string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (!clientIds.length) return out;
    const rows = await this.db
      .tx()
      .selectDistinctOn([clientConsents.clientId, clientConsents.kind], { clientId: clientConsents.clientId, granted: clientConsents.granted })
      .from(clientConsents)
      .where(
        and(
          eq(clientConsents.organizationId, orgId),
          inArray(clientConsents.clientId, [...clientIds]),
          inArray(clientConsents.kind, [...RECORD_CONSENT_KINDS]),
        ),
      )
      .orderBy(clientConsents.clientId, clientConsents.kind, desc(clientConsents.decidedAt), desc(clientConsents.id));
    for (const r of rows) if (r.granted) out.set(r.clientId, (out.get(r.clientId) ?? 0) + 1);
    return out;
  }
}
