import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ERROR_CODES,
  LEARNING_RESOURCES_MAX,
  type LearningCategory,
  LearningResource,
  LearningResourceInput,
  LearningResourceSummary,
} from '@sn/shared';
import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { DatabaseService } from '../../database/database.service';
import { learningResources } from '../../database/schema';

type Row = typeof learningResources.$inferSelect;

const conflict = (message: string) => new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, message);

function toSummary(r: Row, replacedById: string | null = null): LearningResourceSummary {
  return {
    id: r.id,
    category: r.category as LearningCategory,
    title: r.title,
    summary: r.summary,
    isPlatform: r.organizationId === null,
    isPublished: r.isPublished,
    basedOnId: r.basedOnId,
    replacedById,
    sortOrder: r.sortOrder,
    updatedAt: r.updatedAt.toISOString(),
  };
}

const byOrder = (a: Row, b: Row) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title, 'es');

/**
 * Guías para el cliente (D94 a D97). Las de la plataforma no se editan; una
 * organización escribe las suyas o copia una de la plataforma, y la copia la
 * reemplaza en el portal, publicada o no (así también se puede ocultar).
 */
@Injectable()
export class LearningService {
  constructor(private readonly db: DatabaseService) {}

  /** Las de la plataforma (publicadas) y las propias, en un solo viaje: son pocas. */
  private async visible(orgId: string): Promise<Row[]> {
    const rows = await this.db
      .tx()
      .select()
      .from(learningResources)
      .where(
        or(
          and(isNull(learningResources.organizationId), eq(learningResources.isPublished, true)),
          eq(learningResources.organizationId, orgId),
        ),
      )
      .orderBy(asc(learningResources.sortOrder), asc(learningResources.title))
      .limit(LEARNING_RESOURCES_MAX + 200);
    return rows;
  }

  private copies(rows: Row[]): Map<string, string> {
    const map = new Map<string, string>();
    for (const r of rows) if (r.organizationId && r.basedOnId) map.set(r.basedOnId, r.id);
    return map;
  }

  /** Para el equipo: todas, con borradores y cuál copia reemplaza a cuál. */
  async list(actor: Actor): Promise<LearningResourceSummary[]> {
    const rows = await this.visible(actor.orgId);
    const copies = this.copies(rows);
    return rows.sort(byOrder).map((r) => toSummary(r, r.organizationId === null ? (copies.get(r.id) ?? null) : null));
  }

  async get(actor: Actor, id: string): Promise<LearningResource> {
    const rows = await this.visible(actor.orgId);
    const row = rows.find((r) => r.id === id);
    if (!row) throw ApiError.notFound('No encontramos esa guía.');
    const replaced = row.organizationId === null ? (this.copies(rows).get(row.id) ?? null) : null;
    return { ...toSummary(row, replaced), bodyMd: row.bodyMd };
  }

  private async own(actor: Actor, id: string): Promise<Row> {
    const [row] = await this.db
      .tx()
      .select()
      .from(learningResources)
      .where(and(eq(learningResources.id, id), or(isNull(learningResources.organizationId), eq(learningResources.organizationId, actor.orgId))))
      .limit(1);
    if (!row) throw ApiError.notFound('No encontramos esa guía.');
    if (row.organizationId === null) throw ApiError.forbidden('Las guías de la plataforma no se editan. Copiala para ajustarla.');
    return row;
  }

  private async ensureRoom(orgId: string): Promise<void> {
    const [r] = await this.db
      .tx()
      .select({ n: sql<number>`count(*)::int` })
      .from(learningResources)
      .where(eq(learningResources.organizationId, orgId));
    if ((r?.n ?? 0) >= LEARNING_RESOURCES_MAX) throw conflict(`Cada organización puede tener hasta ${LEARNING_RESOURCES_MAX} guías propias.`);
  }

  async create(actor: Actor, input: LearningResourceInput, basedOnId: string | null = null): Promise<LearningResource> {
    await this.ensureRoom(actor.orgId);
    const [row] = await this.db
      .tx()
      .insert(learningResources)
      .values({
        organizationId: actor.orgId,
        basedOnId,
        category: input.category,
        title: input.title,
        summary: input.summary,
        bodyMd: input.bodyMd,
        isPublished: input.isPublished,
        sortOrder: input.sortOrder,
        createdBy: actor.userId,
      })
      .returning();
    return { ...toSummary(row!), bodyMd: row!.bodyMd };
  }

  async update(actor: Actor, id: string, input: LearningResourceInput): Promise<LearningResource> {
    await this.own(actor, id);
    const [row] = await this.db
      .tx()
      .update(learningResources)
      .set({
        category: input.category,
        title: input.title,
        summary: input.summary,
        bodyMd: input.bodyMd,
        isPublished: input.isPublished,
        sortOrder: input.sortOrder,
      })
      .where(and(eq(learningResources.organizationId, actor.orgId), eq(learningResources.id, id)))
      .returning();
    return { ...toSummary(row!), bodyMd: row!.bodyMd };
  }

  /**
   * Copia propia, sin publicar. La copia de una guía de la plataforma la
   * reemplaza en el portal desde ya; mientras no se publique, esa guía no se
   * ve (sirve para ocultarla).
   */
  async copy(actor: Actor, id: string): Promise<LearningResource> {
    const source = await this.get(actor, id);
    if (source.isPlatform && source.replacedById) throw conflict('Ya tienen una copia de esta guía. Editá esa.');
    return this.create(
      actor,
      {
        category: source.category,
        title: source.isPlatform ? source.title : `${source.title} (copia)`,
        summary: source.summary,
        bodyMd: source.bodyMd,
        isPublished: false,
        sortOrder: source.sortOrder,
      },
      source.isPlatform ? source.id : null,
    );
  }

  /** Borrar una guía propia. Si era copia, vuelve a verse la de la plataforma. */
  async remove(actor: Actor, id: string): Promise<void> {
    await this.own(actor, id);
    await this.db
      .tx()
      .delete(learningResources)
      .where(and(eq(learningResources.organizationId, actor.orgId), eq(learningResources.id, id)));
  }

  // ---------------------------------------------------------------------------
  // Portal
  // ---------------------------------------------------------------------------

  /** Lo que ve el cliente: las propias publicadas y las de la plataforma que nadie reemplazó. */
  private async published(orgId: string): Promise<Row[]> {
    const rows = await this.visible(orgId);
    const copies = this.copies(rows);
    return rows.filter((r) => (r.organizationId === null ? !copies.has(r.id) : r.isPublished)).sort(byOrder);
  }

  async portalList(actor: Actor): Promise<LearningResourceSummary[]> {
    return (await this.published(actor.orgId)).map((r) => toSummary(r));
  }

  async portalGet(actor: Actor, id: string): Promise<LearningResource> {
    const row = (await this.published(actor.orgId)).find((r) => r.id === id);
    if (!row) throw ApiError.notFound('No encontramos esa guía.');
    return { ...toSummary(row), bodyMd: row.bodyMd };
  }
}
