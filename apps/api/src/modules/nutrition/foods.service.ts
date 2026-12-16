import { HttpStatus, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import {
  type Allergen,
  ERROR_CODES,
  type ExchangeValues,
  Food,
  FoodGroup,
  FoodGroupUpdate,
  FoodInput,
  FoodListQuery,
  FoodPortion,
  FoodPortionInput,
  FoodUpdate,
  Page,
} from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { DatabaseService } from '../../database/database.service';
import { foodGroups, foodPortions, foods, mealPlanItems } from '../../database/schema';

type FoodRow = typeof foods.$inferSelect;

/** Lo que necesita un plan de cada alimento al guardar y al leer. */
export interface FoodForPlan {
  id: string;
  name: string;
  isActive: boolean;
  kcal100g: number | null;
  protein100g: number | null;
  carbs100g: number | null;
  fat100g: number | null;
  allergenCodes: Allergen[];
  portions: Map<string, { name: string; grams: number }>;
}

const invalid = (message: string, fields?: Record<string, string>) => new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, message, fields);

/** El orden de la lista es el nombre sin tildes ni mayúsculas (`search_text`), así "Ñame" no queda al final. */
function encodeCursor(r: Pick<FoodRow, 'searchText' | 'id'>): string {
  return Buffer.from(JSON.stringify([r.searchText, r.id])).toString('base64url');
}

/** El mismo orden que `ORDER BY search_text, id` (intercalación C: por código de cada carácter). */
function compareKey(a: Pick<FoodRow, 'searchText' | 'id'>, b: Pick<FoodRow, 'searchText' | 'id'>): number {
  const x = a.searchText ?? '';
  const y = b.searchText ?? '';
  if (x !== y) return x < y ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function decodeCursor(cursor: string): [string, string] | null {
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'string' && /^[0-9a-f-]{36}$/i.test(v[1])) {
      return v as [string, string];
    }
  } catch {
    // cursor dañado
  }
  return null;
}

/** Texto de búsqueda para LIKE: sin comodines del usuario. */
function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Deja una sola medida por defecto: la primera marcada. */
function normalizePortions(portions: readonly FoodPortionInput[]): FoodPortionInput[] {
  let seen = false;
  return portions.map((p) => {
    const isDefault = !!p.isDefault && !seen;
    if (isDefault) seen = true;
    return { ...p, isDefault };
  });
}

/**
 * Base de alimentos y grupos de intercambio. La plataforma trae una base
 * global que nadie edita; cada organización agrega sus propios alimentos y
 * puede ajustar el valor de los intercambios a la tabla que usa.
 */
@Injectable()
export class FoodsService {
  constructor(private readonly db: DatabaseService) {}

  // ---------------------------------------------------------------------------
  // Grupos de intercambio
  // ---------------------------------------------------------------------------

  /** Grupos vigentes: los de la plataforma, reemplazados por los propios con el mismo código. */
  async groups(orgId: string): Promise<FoodGroup[]> {
    const rows = await this.db
      .tx()
      .select()
      .from(foodGroups)
      .where(or(isNull(foodGroups.organizationId), eq(foodGroups.organizationId, orgId)))
      .orderBy(asc(foodGroups.sortOrder), asc(foodGroups.code));
    const byCode = new Map<string, FoodGroup>();
    for (const r of rows) {
      const isPlatform = r.organizationId === null;
      if (isPlatform && byCode.has(r.code)) continue;
      const platformId = isPlatform ? r.id : (rows.find((g) => g.organizationId === null && g.code === r.code)?.id ?? r.id);
      byCode.set(r.code, {
        id: platformId,
        code: r.code,
        name: r.name,
        exchangeKcal: r.exchangeKcal ?? null,
        exchangeProteinG: r.exchangeProteinG ?? null,
        exchangeCarbsG: r.exchangeCarbsG ?? null,
        exchangeFatG: r.exchangeFatG ?? null,
        sortOrder: r.sortOrder,
        isPlatform,
      });
    }
    return [...byCode.values()];
  }

  /** Valores de cada intercambio por código, para los cálculos del plan. */
  async exchangeValues(orgId: string): Promise<Map<string, ExchangeValues>> {
    return new Map((await this.groups(orgId)).map((g) => [g.code, g]));
  }

  /** Ajusta el valor de un intercambio para la organización (crea su propia fila del grupo). */
  async updateGroup(actor: Actor, code: string, input: FoodGroupUpdate): Promise<FoodGroup> {
    const current = (await this.groups(actor.orgId)).find((g) => g.code === code);
    if (!current) throw ApiError.notFound('Ese grupo no existe.');
    const set = {
      ...(input.exchangeKcal !== undefined ? { exchangeKcal: input.exchangeKcal } : {}),
      ...(input.exchangeProteinG !== undefined ? { exchangeProteinG: input.exchangeProteinG } : {}),
      ...(input.exchangeCarbsG !== undefined ? { exchangeCarbsG: input.exchangeCarbsG } : {}),
      ...(input.exchangeFatG !== undefined ? { exchangeFatG: input.exchangeFatG } : {}),
    };
    if (current.isPlatform) {
      await this.db
        .tx()
        .insert(foodGroups)
        .values({
          organizationId: actor.orgId,
          code,
          name: current.name,
          sortOrder: current.sortOrder,
          exchangeKcal: current.exchangeKcal,
          exchangeProteinG: current.exchangeProteinG,
          exchangeCarbsG: current.exchangeCarbsG,
          exchangeFatG: current.exchangeFatG,
          ...set,
        });
    } else if (Object.keys(set).length) {
      await this.db
        .tx()
        .update(foodGroups)
        .set(set)
        .where(and(eq(foodGroups.organizationId, actor.orgId), eq(foodGroups.code, code)));
    }
    return (await this.groups(actor.orgId)).find((g) => g.code === code)!;
  }

  /** Id del grupo para guardar en un alimento: siempre el de la plataforma si existe. */
  private async groupIdFor(orgId: string, code: string | null | undefined): Promise<string | null> {
    if (!code) return null;
    const g = (await this.groups(orgId)).find((x) => x.code === code);
    if (!g) throw invalid('Revisá los datos marcados.', { groupCode: 'Ese grupo no existe.' });
    return g.id;
  }

  // ---------------------------------------------------------------------------
  // Alimentos
  // ---------------------------------------------------------------------------

  private async portionsOf(foodIds: readonly string[]): Promise<Map<string, FoodPortion[]>> {
    const map = new Map<string, FoodPortion[]>();
    if (!foodIds.length) return map;
    const rows = await this.db
      .tx()
      .select()
      .from(foodPortions)
      .where(inArray(foodPortions.foodId, [...foodIds]))
      .orderBy(asc(foodPortions.foodId), sql`${foodPortions.isDefault} DESC`, asc(foodPortions.grams));
    for (const r of rows) {
      const list = map.get(r.foodId) ?? [];
      list.push({ id: r.id, name: r.name, grams: r.grams, isDefault: r.isDefault });
      map.set(r.foodId, list);
    }
    return map;
  }

  private toFood(r: FoodRow, groupCode: string | null, portions: FoodPortion[]): Food {
    return {
      id: r.id,
      name: r.name,
      groupCode,
      brand: r.brand ?? null,
      source: r.source,
      kcal100g: r.kcal100g ?? null,
      protein100g: r.protein100g ?? null,
      carbs100g: r.carbs100g ?? null,
      fat100g: r.fat100g ?? null,
      fiber100g: r.fiber100g ?? null,
      sugar100g: r.sugar100g ?? null,
      sodiumMg100g: r.sodiumMg100g ?? null,
      allergenCodes: r.allergenCodes as Allergen[],
      portions,
      isActive: r.isActive,
      isPlatform: r.organizationId === null,
    };
  }

  private visible(orgId: string) {
    return or(isNull(foods.organizationId), eq(foods.organizationId, orgId))!;
  }

  /**
   * Búsqueda por nombre (sin tildes ni mayúsculas), por orden alfabético y con cursor.
   *
   * La base de la plataforma y los alimentos propios se leen por separado, cada
   * uno por su índice parcial ya ordenado, y se mezclan aquí: con un solo
   * `organization_id IS NULL OR organization_id = …` Postgres termina leyendo
   * toda la tabla, que crece con los alimentos de todas las organizaciones.
   */
  async list(actor: Actor, query: FoodListQuery): Promise<Page<Food>> {
    const groups = await this.groups(actor.orgId);
    const codeOf = new Map(groups.map((g) => [g.id, g.code]));
    const common = [];
    if (!query.includeInactive) common.push(eq(foods.isActive, true));
    // search_text ya está sin tildes y en minúsculas; el índice de trigramas atiende el LIKE.
    if (query.q) common.push(sql`${foods.searchText} LIKE app.normalize_text(${likePattern(query.q)})`);
    if (query.group) {
      const g = groups.find((x) => x.code === query.group);
      if (!g) return { items: [], nextCursor: null };
      common.push(eq(foods.foodGroupId, g.id));
    }

    let rows: FoodRow[];
    if (query.ids) {
      rows = await this.db
        .tx()
        .select()
        .from(foods)
        .where(and(this.visible(actor.orgId), inArray(foods.id, query.ids), ...common))
        .orderBy(asc(foods.searchText), asc(foods.id))
        .limit(query.ids.length);
    } else {
      if (query.cursor) {
        const c = decodeCursor(query.cursor);
        if (!c) throw invalid('La página pedida no es válida.');
        common.push(sql`(${foods.searchText}, ${foods.id}) > (${c[0]}, ${c[1]}::uuid)`);
      }
      const scopes = query.scope === 'own' ? [eq(foods.organizationId, actor.orgId)] : [isNull(foods.organizationId), eq(foods.organizationId, actor.orgId)];
      rows = [];
      // Una consulta por origen, una después de la otra (la transacción es una sola conexión).
      for (const scope of scopes) {
        const part = await this.db
          .tx()
          .select()
          .from(foods)
          .where(and(scope, ...common))
          .orderBy(asc(foods.searchText), asc(foods.id))
          .limit(query.limit + 1);
        rows.push(...part);
      }
      rows.sort((a, b) => compareKey(a, b));
      rows = rows.slice(0, query.limit + 1);
    }
    const page = query.ids ? rows : rows.slice(0, query.limit);
    const portions = await this.portionsOf(page.map((r) => r.id));
    const last = page[page.length - 1];
    return {
      items: page.map((r) => this.toFood(r, r.foodGroupId ? (codeOf.get(r.foodGroupId) ?? null) : null, portions.get(r.id) ?? [])),
      nextCursor: !query.ids && rows.length > query.limit && last ? encodeCursor(last) : null,
    };
  }

  async get(actor: Actor, id: string): Promise<Food> {
    const [row] = await this.db
      .tx()
      .select({ food: foods, groupCode: foodGroups.code })
      .from(foods)
      .leftJoin(foodGroups, eq(foodGroups.id, foods.foodGroupId))
      .where(and(eq(foods.id, id), this.visible(actor.orgId)))
      .limit(1);
    if (!row) throw ApiError.notFound('No encontramos ese alimento.');
    const portions = await this.portionsOf([id]);
    return this.toFood(row.food, row.groupCode ?? null, portions.get(id) ?? []);
  }

  private values(input: FoodUpdate) {
    const keys = ['name', 'brand', 'kcal100g', 'protein100g', 'carbs100g', 'fat100g', 'fiber100g', 'sugar100g', 'sodiumMg100g', 'isActive'] as const;
    const set: Partial<typeof foods.$inferInsert> = {};
    for (const k of keys) if (input[k] !== undefined) (set as Record<string, unknown>)[k] = input[k];
    if (input.allergenCodes !== undefined) set.allergenCodes = [...new Set(input.allergenCodes)];
    return set;
  }

  async create(actor: Actor, input: FoodInput): Promise<Food> {
    const foodGroupId = await this.groupIdFor(actor.orgId, input.groupCode);
    const [row] = await this.db
      .tx()
      .insert(foods)
      .values({ ...this.values(input), name: input.name, organizationId: actor.orgId, foodGroupId, source: 'custom', createdBy: actor.userId })
      .returning({ id: foods.id });
    const portions = normalizePortions(input.portions ?? []);
    if (portions.length) {
      await this.db
        .tx()
        .insert(foodPortions)
        .values(portions.map((p) => ({ foodId: row!.id, organizationId: actor.orgId, name: p.name, grams: p.grams, isDefault: !!p.isDefault })));
    }
    return this.get(actor, row!.id);
  }

  /** Solo los alimentos propios se editan; los de la plataforma se copian como propios. */
  async update(actor: Actor, id: string, input: FoodUpdate): Promise<Food> {
    const [row] = await this.db
      .tx()
      .select({ organizationId: foods.organizationId })
      .from(foods)
      .where(and(eq(foods.id, id), this.visible(actor.orgId)))
      .limit(1);
    if (!row) throw ApiError.notFound('No encontramos ese alimento.');
    if (row.organizationId === null) throw ApiError.forbidden('Los alimentos de la base de la plataforma no se editan. Creá una copia propia.');

    const set = this.values(input);
    if (input.groupCode !== undefined) set.foodGroupId = await this.groupIdFor(actor.orgId, input.groupCode);
    if (Object.keys(set).length) {
      await this.db
        .tx()
        .update(foods)
        .set(set)
        .where(and(eq(foods.organizationId, actor.orgId), eq(foods.id, id)));
    }
    if (input.portions !== undefined) await this.replacePortions(actor.orgId, id, normalizePortions(input.portions));
    return this.get(actor, id);
  }

  /**
   * Guarda las medidas caseras: actualiza las que vienen con id, agrega las
   * nuevas y quita las que faltan, salvo que algún plan las use.
   */
  private async replacePortions(orgId: string, foodId: string, portions: FoodPortionInput[]): Promise<void> {
    const tx = this.db.tx();
    const existing = await tx.select({ id: foodPortions.id }).from(foodPortions).where(eq(foodPortions.foodId, foodId));
    const existingIds = new Set(existing.map((p) => p.id));
    const fields: Record<string, string> = {};
    portions.forEach((p, i) => {
      if (p.id && !existingIds.has(p.id)) fields[`portions.${i}.id`] = 'Esa medida no es de este alimento.';
    });
    if (Object.keys(fields).length) throw invalid('Revisá los datos marcados.', fields);

    const keep = new Set(portions.map((p) => p.id).filter((x): x is string => !!x));
    const removed = [...existingIds].filter((x) => !keep.has(x));
    if (removed.length) {
      const used = await tx
        .select({ id: mealPlanItems.foodPortionId })
        .from(mealPlanItems)
        .where(and(eq(mealPlanItems.organizationId, orgId), inArray(mealPlanItems.foodPortionId, removed)))
        .limit(1);
      if (used.length) {
        throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Una de las medidas que quitaste se usa en un plan. Dejala o cambiale el nombre.', {
          portions: 'Una medida que se usa en un plan no se puede quitar.',
        });
      }
      await tx.delete(foodPortions).where(and(eq(foodPortions.organizationId, orgId), inArray(foodPortions.id, removed)));
    }
    for (const p of portions.filter((x) => x.id)) {
      await tx
        .update(foodPortions)
        .set({ name: p.name, grams: p.grams, isDefault: !!p.isDefault })
        .where(and(eq(foodPortions.organizationId, orgId), eq(foodPortions.id, p.id!)));
    }
    const added = portions.filter((x) => !x.id);
    if (added.length) {
      await tx.insert(foodPortions).values(added.map((p) => ({ foodId, organizationId: orgId, name: p.name, grams: p.grams, isDefault: !!p.isDefault })));
    }
  }

  // ---------------------------------------------------------------------------
  // Para los planes
  // ---------------------------------------------------------------------------

  /** Alimentos visibles para la organización, con sus medidas, en dos consultas. */
  async forPlans(orgId: string, ids: readonly string[]): Promise<Map<string, FoodForPlan>> {
    const map = new Map<string, FoodForPlan>();
    const unique = [...new Set(ids)];
    if (!unique.length) return map;
    const rows = await this.db
      .tx()
      .select()
      .from(foods)
      .where(and(inArray(foods.id, unique), this.visible(orgId)));
    const portions = await this.portionsOf(rows.map((r) => r.id));
    for (const r of rows) {
      map.set(r.id, {
        id: r.id,
        name: r.name,
        isActive: r.isActive,
        kcal100g: r.kcal100g ?? null,
        protein100g: r.protein100g ?? null,
        carbs100g: r.carbs100g ?? null,
        fat100g: r.fat100g ?? null,
        allergenCodes: r.allergenCodes as Allergen[],
        portions: new Map((portions.get(r.id) ?? []).map((p) => [p.id, { name: p.name, grams: p.grams }])),
      });
    }
    return map;
  }
}
