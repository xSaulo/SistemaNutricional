import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ERROR_CODES,
  QuestionnaireContent,
  QuestionnaireCreate,
  QuestionnaireQuestion,
  QuestionnaireTemplate,
  QuestionnaireTemplateSummary,
} from '@sn/shared';
import { and, asc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { uuidv7 } from '../../common/ids';
import { DatabaseService } from '../../database/database.service';
import { clientQuestionnaireSchedules, questionnaireQuestions, questionnaireTemplates } from '../../database/schema';

type TemplateRow = typeof questionnaireTemplates.$inferSelect;
type QuestionRow = typeof questionnaireQuestions.$inferSelect;

const TEMPLATES_LIMIT = 200;

const invalid = (fields: Record<string, string>) => new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Revisá los datos marcados.', fields);
const conflict = (message: string) => new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, message);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function toQuestion(q: QuestionRow): QuestionnaireQuestion {
  return {
    id: q.id,
    key: q.key,
    prompt: q.prompt,
    questionType: q.questionType,
    scaleMin: q.scaleMin ?? null,
    scaleMax: q.scaleMax ?? null,
    options: q.options ?? null,
    isRequired: q.isRequired,
  };
}

/** Lo que las respuestas necesitan de una versión de plantilla. */
export interface TemplateVersionInfo {
  id: string;
  name: string;
  version: number;
  questions: QuestionnaireQuestion[];
}

/**
 * Plantillas del cuestionario semanal (D70): la inicial de la plataforma (se
 * usa tal cual o se copia) y las propias, con versiones. Una versión publicada
 * no se edita: se prepara la siguiente y, al publicarla, los clientes que
 * usaban la anterior pasan a la nueva. Las preguntas conservan su llave entre
 * versiones para poder comparar semanas.
 */
@Injectable()
export class QuestionnaireTemplatesService {
  constructor(private readonly db: DatabaseService) {}

  // ---------------------------------------------------------------------------
  // Lectura
  // ---------------------------------------------------------------------------

  private async row(actor: Actor, id: string): Promise<TemplateRow | null> {
    const [row] = await this.db
      .tx()
      .select()
      .from(questionnaireTemplates)
      .where(
        and(
          eq(questionnaireTemplates.id, id),
          or(isNull(questionnaireTemplates.organizationId), eq(questionnaireTemplates.organizationId, actor.orgId)),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  private async visibleRow(actor: Actor, id: string): Promise<TemplateRow> {
    const row = await this.row(actor, id);
    if (!row) throw ApiError.notFound('No encontramos ese cuestionario.');
    return row;
  }

  /** Una plantilla propia; las de la plataforma no se editan. */
  private async ownRow(actor: Actor, id: string): Promise<TemplateRow> {
    const row = await this.visibleRow(actor, id);
    if (!row.organizationId) throw conflict('El cuestionario de la plataforma no se edita. Hacé una copia para cambiarlo.');
    return row;
  }

  private async questionsOf(templateIds: readonly string[]): Promise<Map<string, QuestionnaireQuestion[]>> {
    const map = new Map<string, QuestionnaireQuestion[]>(templateIds.map((id) => [id, []]));
    if (!templateIds.length) return map;
    const rows = await this.db
      .tx()
      .select()
      .from(questionnaireQuestions)
      .where(inArray(questionnaireQuestions.templateId, [...new Set(templateIds)]))
      .orderBy(asc(questionnaireQuestions.templateId), asc(questionnaireQuestions.sortOrder));
    for (const q of rows) map.get(q.templateId)?.push(toQuestion(q));
    return map;
  }

  /** Cuántos clientes de la organización usan cada versión. */
  private async clientCounts(orgId: string, templateIds: readonly string[]): Promise<Map<string, number>> {
    if (!templateIds.length) return new Map();
    const rows = await this.db
      .tx()
      .select({ templateId: clientQuestionnaireSchedules.templateId, n: sql<number>`count(*)::int` })
      .from(clientQuestionnaireSchedules)
      .where(and(eq(clientQuestionnaireSchedules.organizationId, orgId), inArray(clientQuestionnaireSchedules.templateId, [...templateIds])))
      .groupBy(clientQuestionnaireSchedules.templateId);
    return new Map(rows.map((r) => [r.templateId, r.n]));
  }

  private summary(row: TemplateRow, questionCount: number, draftId: string | null, clientCount: number): QuestionnaireTemplateSummary {
    return {
      id: row.id,
      familyId: row.familyId,
      isPlatform: row.organizationId == null,
      name: row.name,
      description: row.description ?? null,
      version: row.version,
      status: row.status,
      questionCount,
      draftId,
      clientCount,
      publishedAt: iso(row.publishedAt),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async draftOf(familyId: string, exceptId: string): Promise<string | null> {
    const [draft] = await this.db
      .tx()
      .select({ id: questionnaireTemplates.id })
      .from(questionnaireTemplates)
      .where(and(eq(questionnaireTemplates.familyId, familyId), eq(questionnaireTemplates.status, 'draft'), ne(questionnaireTemplates.id, exceptId)))
      .limit(1);
    return draft?.id ?? null;
  }

  private async full(actor: Actor, row: TemplateRow): Promise<QuestionnaireTemplate> {
    const [questions, counts, draftId] = await Promise.all([
      this.questionsOf([row.id]),
      this.clientCounts(actor.orgId, [row.id]),
      row.status === 'published' && row.organizationId ? this.draftOf(row.familyId, row.id) : Promise.resolve(null),
    ]);
    const list = questions.get(row.id) ?? [];
    return { ...this.summary(row, list.length, draftId, counts.get(row.id) ?? 0), questions: list };
  }

  /**
   * Plantillas que se pueden usar: una entrada por familia (la versión
   * publicada, o el borrador si todavía no se publica ninguna). Con archived,
   * las propias archivadas.
   */
  async list(actor: Actor, archived: boolean): Promise<QuestionnaireTemplateSummary[]> {
    const rows = await this.db
      .tx()
      .select()
      .from(questionnaireTemplates)
      .where(
        and(
          eq(questionnaireTemplates.kind, 'weekly_checkin'),
          archived
            ? and(eq(questionnaireTemplates.organizationId, actor.orgId), eq(questionnaireTemplates.status, 'retired'))
            : and(
                or(isNull(questionnaireTemplates.organizationId), eq(questionnaireTemplates.organizationId, actor.orgId)),
                ne(questionnaireTemplates.status, 'retired'),
              ),
        ),
      )
      .orderBy(asc(questionnaireTemplates.name), asc(questionnaireTemplates.version))
      .limit(TEMPLATES_LIMIT);

    let shown: TemplateRow[] = rows;
    const drafts = new Map<string, string>();
    if (!archived) {
      const byFamily = new Map<string, TemplateRow>();
      for (const r of rows) {
        if (r.status === 'draft') drafts.set(r.familyId, r.id);
        const prev = byFamily.get(r.familyId);
        if (!prev || (prev.status === 'draft' && r.status === 'published')) byFamily.set(r.familyId, r);
      }
      shown = [...byFamily.values()];
    }
    const ids = shown.map((r) => r.id);
    const [questions, counts] = await Promise.all([this.questionsOf(ids), this.clientCounts(actor.orgId, ids)]);
    return shown
      .map((r) =>
        this.summary(r, questions.get(r.id)?.length ?? 0, r.status === 'published' ? (drafts.get(r.familyId) ?? null) : null, counts.get(r.id) ?? 0),
      )
      .sort((a, b) => Number(b.isPlatform) - Number(a.isPlatform) || a.name.localeCompare(b.name, 'es'));
  }

  async get(actor: Actor, id: string): Promise<QuestionnaireTemplate> {
    return this.full(actor, await this.visibleRow(actor, id));
  }

  // ---------------------------------------------------------------------------
  // Escritura
  // ---------------------------------------------------------------------------

  private async writeQuestions(orgId: string, templateId: string, questions: QuestionnaireContent['questions']): Promise<void> {
    const tx = this.db.tx();
    await tx.delete(questionnaireQuestions).where(eq(questionnaireQuestions.templateId, templateId));
    if (!questions.length) return;
    await tx.insert(questionnaireQuestions).values(
      questions.map((q, i) => ({
        id: uuidv7(),
        templateId,
        organizationId: orgId,
        key: q.key,
        prompt: q.prompt,
        questionType: q.questionType,
        scaleMin: q.scaleMin,
        scaleMax: q.scaleMax,
        options: q.options,
        isRequired: q.isRequired,
        sortOrder: i,
      })),
    );
  }

  private copyable(questions: readonly QuestionnaireQuestion[]): QuestionnaireContent['questions'] {
    return questions.map((q) => ({
      key: q.key,
      prompt: q.prompt,
      questionType: q.questionType,
      scaleMin: q.scaleMin,
      scaleMax: q.scaleMax,
      options: q.options,
      isRequired: q.isRequired,
    }));
  }

  /** Plantilla nueva (versión 1), en blanco o copiada de otra. */
  async create(actor: Actor, input: QuestionnaireCreate): Promise<QuestionnaireTemplate> {
    const from = input.fromId ? await this.row(actor, input.fromId) : null;
    if (input.fromId && !from) throw invalid({ fromId: 'No encontramos el cuestionario de origen.' });
    const id = uuidv7();
    const name = input.name ?? (from ? `${from.name} (copia)` : 'Cuestionario semanal');
    const [row] = await this.db
      .tx()
      .insert(questionnaireTemplates)
      .values({
        id,
        organizationId: actor.orgId,
        familyId: id,
        kind: 'weekly_checkin',
        name,
        description: from?.description ?? null,
        version: 1,
        status: 'draft',
        createdBy: actor.userId,
      })
      .returning();
    if (from) await this.writeQuestions(actor.orgId, id, this.copyable((await this.questionsOf([from.id])).get(from.id) ?? []));
    return this.full(actor, row!);
  }

  /** Guarda un borrador completo. */
  async save(actor: Actor, id: string, content: QuestionnaireContent): Promise<QuestionnaireTemplate> {
    const row = await this.ownRow(actor, id);
    if (row.status !== 'draft') throw conflict('Esta versión ya se publicó y no se cambia. Prepará una versión nueva para corregirla.');
    await this.writeQuestions(actor.orgId, id, content.questions);
    const [updated] = await this.db
      .tx()
      .update(questionnaireTemplates)
      .set({ name: content.name, description: content.description })
      .where(eq(questionnaireTemplates.id, id))
      .returning();
    return this.full(actor, updated!);
  }

  /** Publica el borrador; la versión publicada anterior se archiva y sus clientes pasan a esta. */
  async publish(actor: Actor, id: string): Promise<QuestionnaireTemplate> {
    const row = await this.ownRow(actor, id);
    if (row.status !== 'draft') throw conflict(row.status === 'published' ? 'Este cuestionario ya está publicado.' : 'Un cuestionario archivado no se publica.');
    const questions = (await this.questionsOf([id])).get(id) ?? [];
    if (!questions.length) throw invalid({ questions: 'Agregá al menos una pregunta antes de publicar.' });
    const tx = this.db.tx();
    const previous = await tx
      .update(questionnaireTemplates)
      .set({ status: 'retired' })
      .where(and(eq(questionnaireTemplates.familyId, row.familyId), eq(questionnaireTemplates.status, 'published')))
      .returning({ id: questionnaireTemplates.id });
    const [updated] = await tx
      .update(questionnaireTemplates)
      .set({ status: 'published', publishedAt: sql`now()` })
      .where(eq(questionnaireTemplates.id, id))
      .returning();
    if (previous.length) {
      await tx
        .update(clientQuestionnaireSchedules)
        .set({ templateId: id })
        .where(
          and(
            eq(clientQuestionnaireSchedules.organizationId, actor.orgId),
            inArray(
              clientQuestionnaireSchedules.templateId,
              previous.map((p) => p.id),
            ),
          ),
        );
    }
    return this.full(actor, updated!);
  }

  /** Borrador de la versión siguiente de una plantilla propia publicada (o el que ya existe). */
  async newVersion(actor: Actor, id: string): Promise<QuestionnaireTemplate> {
    const row = await this.ownRow(actor, id);
    if (row.status !== 'published') throw conflict('Solo se prepara una versión nueva de un cuestionario publicado.');
    const existing = await this.draftOf(row.familyId, row.id);
    if (existing) return this.full(actor, (await this.row(actor, existing))!);
    const [{ next } = { next: row.version + 1 }] = await this.db
      .tx()
      .select({ next: sql<number>`max(${questionnaireTemplates.version})::int + 1` })
      .from(questionnaireTemplates)
      .where(eq(questionnaireTemplates.familyId, row.familyId));
    const newId = uuidv7();
    const [created] = await this.db
      .tx()
      .insert(questionnaireTemplates)
      .values({
        id: newId,
        organizationId: actor.orgId,
        familyId: row.familyId,
        kind: row.kind,
        name: row.name,
        description: row.description,
        version: next,
        status: 'draft',
        parentTemplateId: row.id,
        createdBy: actor.userId,
      })
      .returning();
    await this.writeQuestions(actor.orgId, newId, this.copyable((await this.questionsOf([row.id])).get(row.id) ?? []));
    return this.full(actor, created!);
  }

  /** Descarta un borrador (nunca se envió) o archiva una versión publicada que ningún cliente usa. */
  async retire(actor: Actor, id: string): Promise<{ deleted: boolean; template: QuestionnaireTemplate | null }> {
    const row = await this.ownRow(actor, id);
    if (row.status === 'draft') {
      await this.db.tx().delete(questionnaireTemplates).where(eq(questionnaireTemplates.id, id));
      return { deleted: true, template: null };
    }
    if (row.status === 'published') {
      const n = (await this.clientCounts(actor.orgId, [id])).get(id) ?? 0;
      if (n > 0)
        throw conflict(
          n === 1
            ? 'Un cliente tiene este cuestionario. Cambiale el cuestionario antes de archivarlo.'
            : `${n} clientes tienen este cuestionario. Cambiales el cuestionario antes de archivarlo.`,
        );
      const draft = await this.draftOf(row.familyId, row.id);
      if (draft) await this.db.tx().delete(questionnaireTemplates).where(eq(questionnaireTemplates.id, draft));
      const [updated] = await this.db.tx().update(questionnaireTemplates).set({ status: 'retired' }).where(eq(questionnaireTemplates.id, id)).returning();
      return { deleted: false, template: await this.full(actor, updated!) };
    }
    return { deleted: false, template: await this.full(actor, row) };
  }

  /** Vuelve a publicar una versión archivada, si su familia no tiene otra publicada. */
  async restore(actor: Actor, id: string): Promise<QuestionnaireTemplate> {
    const row = await this.ownRow(actor, id);
    if (row.status !== 'retired') return this.full(actor, row);
    const [published] = await this.db
      .tx()
      .select({ id: questionnaireTemplates.id })
      .from(questionnaireTemplates)
      .where(and(eq(questionnaireTemplates.familyId, row.familyId), eq(questionnaireTemplates.status, 'published')))
      .limit(1);
    if (published) throw conflict('Hay una versión más nueva de este cuestionario publicada. Usá esa.');
    const [updated] = await this.db.tx().update(questionnaireTemplates).set({ status: 'published' }).where(eq(questionnaireTemplates.id, id)).returning();
    return this.full(actor, updated!);
  }

  // ---------------------------------------------------------------------------
  // Para el horario y las respuestas (uso interno)
  // ---------------------------------------------------------------------------

  /** Una plantilla publicada que la organización puede asignar. */
  async assignable(actor: Actor, id: string): Promise<TemplateRow> {
    const row = await this.row(actor, id);
    if (!row || row.status !== 'published' || row.kind !== 'weekly_checkin') throw invalid({ templateId: 'Elegí un cuestionario publicado.' });
    return row;
  }

  /** Nombre, versión y preguntas de varias versiones, en dos consultas. */
  async versions(templateIds: readonly string[]): Promise<Map<string, TemplateVersionInfo>> {
    const ids = [...new Set(templateIds)];
    if (!ids.length) return new Map();
    const rows = await this.db
      .tx()
      .select({ id: questionnaireTemplates.id, name: questionnaireTemplates.name, version: questionnaireTemplates.version })
      .from(questionnaireTemplates)
      .where(inArray(questionnaireTemplates.id, ids));
    const questions = await this.questionsOf(ids);
    return new Map(rows.map((r) => [r.id, { ...r, questions: questions.get(r.id) ?? [] }]));
  }
}
