import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  AI_RULES,
  AiProgressRequest,
  AiStatus,
  AiSummariesQuery,
  AiSummary,
  AiSummaryPage,
  AiSummaryUpdate,
  ERROR_CODES,
} from '@sn/shared';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { ENV, Env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { ExportRow } from '../../database/export-rows';
import { aiRequests, aiSummaries } from '../../database/schema';
import { ClientsService } from '../clients/clients.service';
import { IamService } from '../iam/iam.service';
import { ConsentsService } from '../records/consents.service';
import { ReportsService } from '../reports/reports.service';
import { AI_PROVIDER, AiProvider, AiProviderError } from './ai-provider';
import { buildProgressInput, PROGRESS_SYSTEM_PROMPT } from './progress-input';

type Row = typeof aiSummaries.$inferSelect;
type RequestStatus = (typeof aiRequests.$inferInsert)['status'];

/** Tope de salida del modelo: el texto pedido es corto, el resto queda para pensar. */
const MAX_OUTPUT_TOKENS = 8000;

function bad(message: string): ApiError {
  return new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, message);
}

function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify([createdAt.toISOString(), id])).toString('base64url');
}

function decodeCursor(cursor: string | undefined): [string, string] | null {
  if (!cursor) return null;
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && v.length === 2 && !Number.isNaN(Date.parse(v[0])) && /^[0-9a-f-]{36}$/i.test(v[1])) return v as [string, string];
  } catch {
    // cursor dañado
  }
  throw bad('La página pedida no es válida.');
}

/**
 * IA de apoyo (D124 a D128). Solo con el consentimiento vigente del cliente,
 * con el mínimo de datos y siempre como borrador que el profesional revisa,
 * corrige o descarta. Cada pedido (y cada intento bloqueado) queda en
 * ai_requests sin el contenido.
 */
@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly consents: ConsentsService,
    private readonly reports: ReportsService,
    private readonly iam: IamService,
    @Inject(ENV) private readonly env: Env,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider | null,
  ) {}

  async status(actor: Actor, clientId: string): Promise<AiStatus> {
    await this.clients.assertAccess(actor, clientId);
    const [consent, usage] = await Promise.all([this.consents.hasConsent(actor.orgId, clientId, 'ai_processing'), this.usage(actor.orgId)]);
    return { enabled: !!this.provider, consent, usedThisMonth: usage.used, monthlyLimit: usage.limit };
  }

  async generateProgress(actor: Actor, clientId: string, body: AiProgressRequest): Promise<AiSummary> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const provider = this.provider;
    if (!provider) {
      throw new ApiError(HttpStatus.SERVICE_UNAVAILABLE, ERROR_CODES.AI_UNAVAILABLE, 'El apoyo con IA no está activado en esta instalación.');
    }
    if (!(await this.consents.hasConsent(actor.orgId, clientId, 'ai_processing'))) {
      await this.logBlocked(actor, clientId, 'blocked_no_consent');
      throw new ApiError(
        HttpStatus.CONFLICT,
        ERROR_CODES.CONFLICT,
        'El cliente no ha dado su consentimiento para el apoyo con inteligencia artificial. Registralo en el expediente antes de pedir un borrador.',
      );
    }
    const usage = await this.usage(actor.orgId);
    if (usage.used >= usage.limit) {
      await this.logBlocked(actor, clientId, 'blocked_limit');
      throw new ApiError(
        HttpStatus.CONFLICT,
        ERROR_CODES.PLAN_LIMIT_REACHED,
        `La organización ya usó los ${usage.limit} pedidos a la IA de este mes. El contador vuelve a cero el primer día del mes.`,
      );
    }

    const report = await this.reports.progressForMember(actor, clientId, { days: body.days });
    const profile = await this.clients.profileForAi(actor.orgId, clientId);
    const input = buildProgressInput(report, profile);
    if (!input.sources.length) {
      throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'No tenés acceso a mediciones, cumplimiento ni cuestionarios de este cliente, así que no hay datos para resumir.');
    }

    const started = Date.now();
    let completion;
    try {
      completion = await provider.complete({ system: PROGRESS_SYSTEM_PROMPT, user: input.user, maxTokens: MAX_OUTPUT_TOKENS });
    } catch (error) {
      const message = error instanceof AiProviderError ? error.message : 'Falla desconocida del proveedor.';
      this.logger.warn(`Pedido a la IA falló: ${message}`);
      await this.logIndependent(actor, clientId, { status: 'error', error: message.slice(0, 300), latencyMs: Date.now() - started, model: provider.model });
      throw new ApiError(HttpStatus.BAD_GATEWAY, ERROR_CODES.AI_FAILED, 'La IA no respondió esta vez. Probá de nuevo en un momento.');
    }
    const latencyMs = Date.now() - started;
    const cost = this.costOf(completion.inputTokens, completion.outputTokens);

    if (completion.refused || !completion.text.trim()) {
      await this.logIndependent(actor, clientId, {
        status: 'refused',
        model: completion.model,
        inputTokens: completion.inputTokens,
        outputTokens: completion.outputTokens,
        costUsd: cost,
        latencyMs,
      });
      throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, ERROR_CODES.AI_FAILED, 'La IA no quiso preparar este borrador. Podés escribir el resumen a mano.');
    }

    const text = completion.text.trim().slice(0, AI_RULES.contentMax);
    const [request] = await this.db
      .tx()
      .insert(aiRequests)
      .values({
        organizationId: actor.orgId,
        userId: actor.userId,
        clientId,
        feature: 'progress_summary',
        provider: provider.name,
        model: completion.model,
        inputTokens: completion.inputTokens,
        outputTokens: completion.outputTokens,
        costUsd: cost,
        latencyMs,
        status: 'ok',
      })
      .returning({ id: aiRequests.id });
    const [row] = await this.db
      .tx()
      .insert(aiSummaries)
      .values({
        organizationId: actor.orgId,
        clientId,
        feature: 'progress_summary',
        periodFrom: report.from,
        periodTo: report.to,
        generatedMd: text,
        contentMd: text,
        sourceRefs: input.sources,
        aiRequestId: request!.id,
        model: completion.model,
        createdBy: actor.userId,
      })
      .returning();
    const [dto] = await this.toDtos(actor.orgId, [row!]);
    return dto!;
  }

  async list(actor: Actor, clientId: string, query: AiSummariesQuery): Promise<AiSummaryPage> {
    await this.clients.assertAccess(actor, clientId);
    const cursor = decodeCursor(query.cursor);
    const rows = await this.db
      .tx()
      .select()
      .from(aiSummaries)
      .where(
        and(
          eq(aiSummaries.organizationId, actor.orgId),
          eq(aiSummaries.clientId, clientId),
          query.includeDiscarded ? undefined : ne(aiSummaries.status, 'discarded'),
          cursor ? sql`(${aiSummaries.createdAt}, ${aiSummaries.id}) < (${cursor[0]}::timestamptz, ${cursor[1]}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(aiSummaries.createdAt), desc(aiSummaries.id))
      .limit(AI_RULES.pageSize + 1);
    const page = rows.slice(0, AI_RULES.pageSize);
    const last = page[page.length - 1];
    return {
      items: await this.toDtos(actor.orgId, page),
      nextCursor: rows.length > AI_RULES.pageSize && last ? encodeCursor(last.createdAt, last.id) : null,
    };
  }

  /** Corregir el texto. Un borrador revisado vuelve a borrador si se cambia. */
  async update(actor: Actor, clientId: string, id: string, body: AiSummaryUpdate): Promise<AiSummary> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const current = await this.row(actor.orgId, clientId, id, true);
    if (current.status === 'discarded') throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Este borrador fue descartado.');
    if (current.contentMd === body.contentMd) return (await this.toDtos(actor.orgId, [current]))[0]!;
    const [row] = await this.db
      .tx()
      .update(aiSummaries)
      .set({ contentMd: body.contentMd, status: 'draft', reviewedAt: null, reviewedBy: null })
      .where(and(eq(aiSummaries.organizationId, actor.orgId), eq(aiSummaries.id, id)))
      .returning();
    return (await this.toDtos(actor.orgId, [row!]))[0]!;
  }

  async review(actor: Actor, clientId: string, id: string): Promise<AiSummary> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const current = await this.row(actor.orgId, clientId, id, true);
    if (current.status === 'discarded') throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Este borrador fue descartado.');
    if (current.status === 'reviewed') return (await this.toDtos(actor.orgId, [current]))[0]!;
    const [row] = await this.db
      .tx()
      .update(aiSummaries)
      .set({ status: 'reviewed', reviewedAt: new Date(), reviewedBy: actor.userId })
      .where(and(eq(aiSummaries.organizationId, actor.orgId), eq(aiSummaries.id, id)))
      .returning();
    return (await this.toDtos(actor.orgId, [row!]))[0]!;
  }

  /** Descartar no borra: el borrador queda oculto de la lista. */
  async discard(actor: Actor, clientId: string, id: string): Promise<AiSummary> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const current = await this.row(actor.orgId, clientId, id, true);
    if (current.status === 'discarded') return (await this.toDtos(actor.orgId, [current]))[0]!;
    const [row] = await this.db
      .tx()
      .update(aiSummaries)
      .set({ status: 'discarded', discardedAt: new Date(), discardedBy: actor.userId })
      .where(and(eq(aiSummaries.organizationId, actor.orgId), eq(aiSummaries.id, id)))
      .returning();
    return (await this.toDtos(actor.orgId, [row!]))[0]!;
  }

  // Exportación de datos del titular ---------------------------------------------

  async exportData(orgId: string, clientId: string): Promise<ExportRow[]> {
    const rows = await this.db
      .tx()
      .select()
      .from(aiSummaries)
      .where(and(eq(aiSummaries.organizationId, orgId), eq(aiSummaries.clientId, clientId)))
      .orderBy(aiSummaries.createdAt, aiSummaries.id);
    return rows.map((r) => ({
      creado: r.createdAt.toISOString(),
      tipo: r.feature,
      estado: r.status,
      periodo: r.periodFrom && r.periodTo ? `${r.periodFrom} a ${r.periodTo}` : null,
      texto: r.contentMd,
      revisado: r.reviewedAt?.toISOString() ?? null,
    }));
  }

  // Ayudas -----------------------------------------------------------------------

  /** Pedidos del mes y tope: el del plan o, si el plan no lo fija, el de la instalación. */
  private async usage(orgId: string): Promise<{ used: number; limit: number }> {
    const result = await this.db
      .tx()
      .execute<{ used: number | null; plan_limit: number | null }>(sql`SELECT app.ai_requests_used(${orgId}) AS used, app.plan_limit(${orgId}, 'ai_requests_month') AS plan_limit`);
    const row = result.rows[0];
    return { used: Number(row?.used ?? 0), limit: row?.plan_limit ?? this.env.AI_MONTHLY_LIMIT };
  }

  private costOf(input: number | null, output: number | null): string | null {
    if (input === null && output === null) return null;
    const usd = ((input ?? 0) * this.env.AI_PRICE_INPUT_PER_MTOK + (output ?? 0) * this.env.AI_PRICE_OUTPUT_PER_MTOK) / 1_000_000;
    return usd.toFixed(6);
  }

  private logBlocked(actor: Actor, clientId: string, status: 'blocked_no_consent' | 'blocked_limit'): Promise<void> {
    return this.logIndependent(actor, clientId, { status, model: this.provider?.model ?? this.env.AI_MODEL });
  }

  /**
   * Registra un pedido en su propia transacción, porque la de la petición se
   * deshace al responder con error y el registro tiene que quedar.
   */
  private async logIndependent(
    actor: Actor,
    clientId: string,
    entry: { status: RequestStatus; model: string; inputTokens?: number | null; outputTokens?: number | null; costUsd?: string | null; latencyMs?: number; error?: string },
  ): Promise<void> {
    await this.db.asTenant({ orgId: actor.orgId, userId: actor.userId }, (tx) =>
      tx.insert(aiRequests).values({
        organizationId: actor.orgId,
        userId: actor.userId,
        clientId,
        feature: 'progress_summary',
        provider: this.provider?.name ?? 'off',
        ...entry,
      }),
    );
  }

  private async row(orgId: string, clientId: string, id: string, lock = false): Promise<Row> {
    const q = this.db
      .tx()
      .select()
      .from(aiSummaries)
      .where(and(eq(aiSummaries.organizationId, orgId), eq(aiSummaries.clientId, clientId), eq(aiSummaries.id, id)))
      .limit(1);
    const [row] = lock ? await q.for('update') : await q;
    if (!row) throw ApiError.notFound('No encontramos ese borrador.');
    return row;
  }

  private async toDtos(orgId: string, rows: Row[]): Promise<AiSummary[]> {
    if (!rows.length) return [];
    const names = await this.iam.namesByUser(orgId, rows.flatMap((r) => [r.createdBy, r.reviewedBy]));
    return rows.map((r) => ({
      id: r.id,
      clientId: r.clientId,
      feature: r.feature,
      status: r.status,
      periodFrom: r.periodFrom,
      periodTo: r.periodTo,
      contentMd: r.contentMd,
      edited: r.contentMd !== r.generatedMd,
      sources: r.sourceRefs,
      model: r.model,
      createdAt: r.createdAt.toISOString(),
      createdByName: r.createdBy ? (names.get(r.createdBy) ?? null) : null,
      reviewedAt: r.reviewedAt?.toISOString() ?? null,
      reviewedByName: r.reviewedBy ? (names.get(r.reviewedBy) ?? null) : null,
    }));
  }
}
