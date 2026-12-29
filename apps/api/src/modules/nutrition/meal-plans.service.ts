import { HttpStatus, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import {
  type Allergen,
  AllergenWarning,
  dateInZone,
  ERROR_CODES,
  exchangeNutrition,
  type FoodGroupCode,
  itemGrams,
  type ItemUnit,
  itemNutrition,
  MealPlan,
  MealPlanContent,
  MealPlanCreate,
  MealPlanItem,
  MealPlanMeal,
  MealPlanOption,
  MealPlanSummary,
  type PortalMealPlan,
  type MealType,
  type Nutrients,
  type PlanStatus,
  type PlanType,
  SaveAsTemplateInput,
  sumNutrients,
} from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { uuidv7 } from '../../common/ids';
import { DatabaseService } from '../../database/database.service';
import { ExportRow, forExport, groupRows } from '../../database/export-rows';
import { foodGroups, foodPortions, foods, mealPlanItems, mealPlanMeals, mealPlanOptions, mealPlans, mealPlanSupplements } from '../../database/schema';
import { ClientsService } from '../clients/clients.service';
import { OrganizationsService } from '../platform/organizations.service';
import { RecordsService } from '../records/records.service';
import { FoodsService } from './foods.service';

type PlanRow = typeof mealPlans.$inferSelect;

/** Lo que el checklist necesita saber de un plan publicado para decidir qué días cubre. */
export interface PublishedPlanSpan {
  id: string;
  title: string;
  version: number;
  notes: string | null;
  waterGoalMl: number | null;
  /** Primer día del plan (si no se indicó, el día en que se publicó). */
  validFrom: string;
  validTo: string | null;
  archivedAt: Date | null;
}

/** Máscaras de días (lunes = bit 1) de las comidas y suplementos de un plan. */
/** published: hay un plan nuevo vigente; false: el cliente quedó sin plan. */
export type PlanChangedListener = (orgId: string, clientId: string, published: boolean) => Promise<void>;

export interface PlanSchedule {
  mealDays: number[];
  supplementDays: number[];
}

/** Planes por cliente que se listan (el historial completo de un cliente cabe de sobra). */
const CLIENT_PLANS_LIMIT = 100;
const TEMPLATES_LIMIT = 200;

const invalid = (fields: Record<string, string>) => new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Revisá los datos marcados.', fields);
const conflict = (message: string) => new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, message);

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** "AAAA-MM-DD" de hoy en la zona horaria dada. */
function todayIn(timeZone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function toSummary(r: PlanRow): MealPlanSummary {
  return {
    id: r.id,
    clientId: r.clientId ?? null,
    isTemplate: r.isTemplate,
    title: r.title,
    status: r.status as PlanStatus,
    planType: r.planType as PlanType,
    version: r.version,
    validFrom: r.validFrom ?? null,
    validTo: r.validTo ?? null,
    energyKcal: r.energyKcal ?? null,
    basedOnPlanId: r.basedOnPlanId ?? null,
    publishedAt: iso(r.publishedAt),
    archivedAt: iso(r.archivedAt),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** Contenido editable de un plan ya cargado, para copiarlo a otro. */
function contentOf(plan: MealPlan, title: string): MealPlanContent {
  return {
    title,
    planType: plan.planType,
    validFrom: null,
    validTo: null,
    energyKcal: plan.energyKcal,
    proteinG: plan.proteinG,
    carbsG: plan.carbsG,
    fatG: plan.fatG,
    waterGoalMl: plan.waterGoalMl,
    notes: plan.notes,
    meals: plan.meals.map((m) => ({
      mealType: m.mealType,
      name: m.name,
      scheduledTime: m.scheduledTime,
      daysOfWeek: m.daysOfWeek,
      exchanges: m.exchanges,
      instructions: m.instructions,
      options: m.options.map((o) => ({
        label: o.label,
        notes: o.notes,
        items: o.items.map((i) => ({ foodId: i.foodId, portionId: i.portionId, description: i.description, quantity: i.quantity, unit: i.unit })),
      })),
    })),
    supplements: plan.supplements.map((x) => ({
      name: x.name,
      dose: x.dose,
      timingNote: x.timingNote,
      scheduledTime: x.scheduledTime,
      daysOfWeek: x.daysOfWeek,
    })),
  };
}

/**
 * Planes alimenticios de cada cliente y plantillas reutilizables.
 *
 * Un plan nace como borrador y se guarda completo cada vez. Al publicarlo
 * queda vigente y ya no cambia: para corregirlo se crea una versión nueva,
 * que al publicarse archiva la anterior. El aporte de cada alimento se copia
 * al guardar, así que un plan no cambia si después cambia el alimento.
 */
@Injectable()
export class MealPlansService {
  private readonly listeners: PlanChangedListener[] = [];

  /** Otros módulos (recordatorios) se enteran cuando cambia el plan vigente de un cliente. */
  onActivePlanChanged(listener: PlanChangedListener): void {
    this.listeners.push(listener);
  }

  private async activeChanged(orgId: string, clientId: string, published: boolean): Promise<void> {
    for (const l of this.listeners) await l(orgId, clientId, published);
  }

  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly records: RecordsService,
    private readonly organizations: OrganizationsService,
    private readonly foods: FoodsService,
  ) {}

  // ---------------------------------------------------------------------------
  // Lectura
  // ---------------------------------------------------------------------------

  private async row(orgId: string, id: string): Promise<PlanRow | null> {
    const [row] = await this.db
      .tx()
      .select()
      .from(mealPlans)
      .where(and(eq(mealPlans.organizationId, orgId), eq(mealPlans.id, id)))
      .limit(1);
    return row ?? null;
  }

  private async clientPlanRow(actor: Actor, clientId: string, id: string, opts: { writable?: boolean } = {}): Promise<PlanRow> {
    await this.clients.assertAccess(actor, clientId, opts);
    const row = await this.row(actor.orgId, id);
    if (!row || row.clientId !== clientId) throw ApiError.notFound('No encontramos ese plan.');
    return row;
  }

  private async templateRow(actor: Actor, id: string): Promise<PlanRow> {
    const row = await this.row(actor.orgId, id);
    if (!row || !row.isTemplate) throw ApiError.notFound('No encontramos esa plantilla.');
    return row;
  }

  /** Carga el plan completo en seis consultas, sin importar cuántos tiempos u opciones tenga. */
  private async load(orgId: string, row: PlanRow, alertCodes: readonly string[] = []): Promise<MealPlan> {
    const tx = this.db.tx();
    // Una transacción usa una sola conexión: las consultas van una tras otra.
    const meals = await tx
      .select()
      .from(mealPlanMeals)
      .where(and(eq(mealPlanMeals.organizationId, orgId), eq(mealPlanMeals.mealPlanId, row.id)))
      .orderBy(asc(mealPlanMeals.sortOrder));
    const supplements = await tx
      .select()
      .from(mealPlanSupplements)
      .where(and(eq(mealPlanSupplements.organizationId, orgId), eq(mealPlanSupplements.mealPlanId, row.id)))
      .orderBy(asc(mealPlanSupplements.sortOrder));
    const groups = await this.foods.exchangeValues(orgId);
    const mealIds = meals.map((m) => m.id);
    const options = mealIds.length
      ? await tx
          .select()
          .from(mealPlanOptions)
          .where(and(eq(mealPlanOptions.organizationId, orgId), inArray(mealPlanOptions.mealId, mealIds)))
          .orderBy(asc(mealPlanOptions.mealId), asc(mealPlanOptions.sortOrder))
      : [];
    const optionIds = options.map((o) => o.id);
    const items = optionIds.length
      ? await tx
          .select({ item: mealPlanItems, foodName: foods.name, allergenCodes: foods.allergenCodes, portionName: foodPortions.name, groupCode: foodGroups.code })
          .from(mealPlanItems)
          .leftJoin(foods, eq(foods.id, mealPlanItems.foodId))
          .leftJoin(foodGroups, eq(foodGroups.id, foods.foodGroupId))
          .leftJoin(foodPortions, eq(foodPortions.id, mealPlanItems.foodPortionId))
          .where(and(eq(mealPlanItems.organizationId, orgId), inArray(mealPlanItems.optionId, optionIds)))
          .orderBy(asc(mealPlanItems.optionId), asc(mealPlanItems.sortOrder))
      : [];

    const itemsByOption = new Map<string, MealPlanItem[]>();
    for (const { item: i, foodName, allergenCodes, portionName, groupCode } of items) {
      const list = itemsByOption.get(i.optionId) ?? [];
      list.push({
        id: i.id,
        foodId: i.foodId ?? null,
        foodName: foodName ?? null,
        foodGroup: (groupCode as FoodGroupCode | null) ?? null,
        portionId: i.foodPortionId ?? null,
        portionName: portionName ?? null,
        description: i.description ?? null,
        quantity: i.quantity ?? null,
        unit: (i.unit as ItemUnit | null) ?? null,
        grams: i.grams ?? null,
        energyKcal: i.energyKcal ?? null,
        proteinG: i.proteinG ?? null,
        carbsG: i.carbsG ?? null,
        fatG: i.fatG ?? null,
        allergenCodes: (allergenCodes ?? []) as Allergen[],
      });
      itemsByOption.set(i.optionId, list);
    }
    const optionsByMeal = new Map<string, MealPlanOption[]>();
    for (const o of options) {
      const list = optionsByMeal.get(o.mealId) ?? [];
      const optItems = itemsByOption.get(o.id) ?? [];
      list.push({ id: o.id, label: o.label, notes: o.notes ?? null, items: optItems, totals: sumNutrients(optItems) });
      optionsByMeal.set(o.mealId, list);
    }
    const planMeals: MealPlanMeal[] = meals.map((m) => ({
      id: m.id,
      mealType: m.mealType as MealType,
      name: m.name,
      scheduledTime: hhmm(m.scheduledTime),
      daysOfWeek: m.daysOfWeek,
      exchanges: m.exchanges as Partial<Record<FoodGroupCode, number>>,
      exchangeTotals: exchangeNutrition(m.exchanges, groups),
      instructions: m.instructions ?? null,
      options: optionsByMeal.get(m.id) ?? [],
    }));

    const alerts = new Set(alertCodes);
    const warnings: AllergenWarning[] = [];
    if (alerts.size) {
      for (const m of planMeals)
        for (const o of m.options)
          for (const i of o.items)
            for (const a of i.allergenCodes)
              if (alerts.has(a)) warnings.push({ allergen: a, foodName: i.foodName ?? i.description ?? '', mealName: m.name, optionLabel: o.label });
    }

    return {
      ...toSummary(row),
      proteinG: row.proteinG ?? null,
      carbsG: row.carbsG ?? null,
      fatG: row.fatG ?? null,
      waterGoalMl: row.waterGoalMl ?? null,
      notes: row.notes ?? null,
      meals: planMeals,
      supplements: supplements.map((s) => ({
        id: s.id,
        name: s.name,
        dose: s.dose ?? null,
        timingNote: s.timingNote ?? null,
        scheduledTime: hhmm(s.scheduledTime),
        daysOfWeek: s.daysOfWeek,
      })),
      estimates: {
        exchanges: sumNutrients(planMeals.map((m) => m.exchangeTotals)),
        firstOptions: sumNutrients(planMeals.map((m) => m.options[0]?.totals)),
      },
      warnings,
    };
  }

  private async loadForClient(orgId: string, row: PlanRow): Promise<MealPlan> {
    const codes = row.clientId ? await this.records.foodAlertCodes(orgId, row.clientId) : [];
    return this.load(orgId, row, codes);
  }

  /** Portal (D163): el plan vigente del cliente de la sesión y lo de «Medicamentos y suplementos» que sale con él. */
  async forPortal(actor: Actor): Promise<PortalMealPlan> {
    if (actor.kind !== 'client' || !actor.clientId) throw ApiError.forbidden();
    const plan = await this.activeFor(actor.orgId, actor.clientId);
    const org = await this.organizations.getAccessInfo(actor.orgId);
    const today = dateInZone(org?.timezone ?? 'America/Costa_Rica');
    const meds = plan ? (await this.records.scheduledMedications(actor.orgId, actor.clientId, today, today)).filter((m) => m.isActive) : [];
    return {
      plan,
      supplements: meds.map((m) => ({ id: m.id, name: m.name, dose: m.dose, timingNote: m.timingNote, scheduledTime: m.scheduledTime, daysOfWeek: m.daysOfWeek })),
    };
  }

  /** Exportación (módulo privacy): todos los planes del cliente y sus versiones, con comidas, opciones, alimentos y suplementos. */
  async exportData(orgId: string, clientId: string): Promise<ExportRow[]> {
    const tx = this.db.tx();
    const plans = forExport(
      await tx
        .select()
        .from(mealPlans)
        .where(and(eq(mealPlans.organizationId, orgId), eq(mealPlans.clientId, clientId)))
        .orderBy(asc(mealPlans.createdAt)),
    );
    const planIds = plans.map((p) => p.id as string);
    if (!planIds.length) return [];
    const meals = forExport(
      await tx
        .select()
        .from(mealPlanMeals)
        .where(and(eq(mealPlanMeals.organizationId, orgId), inArray(mealPlanMeals.mealPlanId, planIds)))
        .orderBy(asc(mealPlanMeals.sortOrder)),
    );
    const mealIds = meals.map((m) => m.id as string);
    const options = mealIds.length
      ? forExport(
          await tx
            .select()
            .from(mealPlanOptions)
            .where(and(eq(mealPlanOptions.organizationId, orgId), inArray(mealPlanOptions.mealId, mealIds)))
            .orderBy(asc(mealPlanOptions.sortOrder)),
        )
      : [];
    const optionIds = options.map((o) => o.id as string);
    const items = optionIds.length
      ? forExport(
          await tx
            .select({ item: mealPlanItems, foodName: foods.name })
            .from(mealPlanItems)
            .leftJoin(foods, eq(foods.id, mealPlanItems.foodId))
            .where(and(eq(mealPlanItems.organizationId, orgId), inArray(mealPlanItems.optionId, optionIds)))
            .orderBy(asc(mealPlanItems.sortOrder))
            .then((rows) => rows.map((r) => ({ ...r.item, foodName: r.foodName }))),
        )
      : [];
    const supplements = forExport(
      await tx
        .select()
        .from(mealPlanSupplements)
        .where(and(eq(mealPlanSupplements.organizationId, orgId), inArray(mealPlanSupplements.mealPlanId, planIds)))
        .orderBy(asc(mealPlanSupplements.sortOrder)),
    );
    const itemsBy = groupRows(items, 'optionId');
    const optionsBy = groupRows(
      options.map((o) => ({ ...o, items: itemsBy.get(o.id as string) ?? [] })),
      'mealId',
    );
    const mealsBy = groupRows(
      meals.map((m) => ({ ...m, options: optionsBy.get(m.id as string) ?? [] })),
      'mealPlanId',
    );
    const supplementsBy = groupRows(supplements, 'mealPlanId');
    return plans.map((p) => ({ ...p, meals: mealsBy.get(p.id as string) ?? [], supplements: supplementsBy.get(p.id as string) ?? [] }));
  }

  async listForClient(actor: Actor, clientId: string): Promise<MealPlanSummary[]> {
    await this.clients.assertAccess(actor, clientId);
    const rows = await this.db
      .tx()
      .select()
      .from(mealPlans)
      .where(and(eq(mealPlans.organizationId, actor.orgId), eq(mealPlans.clientId, clientId)))
      .orderBy(desc(mealPlans.createdAt))
      .limit(CLIENT_PLANS_LIMIT);
    return rows.map(toSummary);
  }

  async getForClient(actor: Actor, clientId: string, id: string): Promise<MealPlan> {
    return this.loadForClient(actor.orgId, await this.clientPlanRow(actor, clientId, id));
  }

  async listTemplates(actor: Actor, archived: boolean): Promise<MealPlanSummary[]> {
    const rows = await this.db
      .tx()
      .select()
      .from(mealPlans)
      .where(
        and(
          eq(mealPlans.organizationId, actor.orgId),
          eq(mealPlans.isTemplate, true),
          archived ? eq(mealPlans.status, 'archived') : ne(mealPlans.status, 'archived'),
        ),
      )
      .orderBy(asc(mealPlans.title))
      .limit(TEMPLATES_LIMIT);
    return rows.map(toSummary);
  }

  async getTemplate(actor: Actor, id: string): Promise<MealPlan> {
    return this.load(actor.orgId, await this.templateRow(actor, id));
  }

  // ---------------------------------------------------------------------------
  // Guardar el contenido
  // ---------------------------------------------------------------------------

  /**
   * Reemplaza tiempos, opciones, líneas y suplementos del plan, en un lote por
   * tabla. Calcula los gramos y el aporte de cada línea con el alimento actual.
   * Solo se usa en borradores y plantillas.
   */
  private async writeContent(orgId: string, planId: string, content: MealPlanContent): Promise<void> {
    const tx = this.db.tx();
    const foodIds = content.meals.flatMap((m) => m.options.flatMap((o) => o.items.map((i) => i.foodId).filter((x): x is string => !!x)));
    const foodMap = await this.foods.forPlans(orgId, foodIds);
    const groups = await this.foods.exchangeValues(orgId);

    const fields: Record<string, string> = {};
    const meals: (typeof mealPlanMeals.$inferInsert)[] = [];
    const options: (typeof mealPlanOptions.$inferInsert)[] = [];
    const items: (typeof mealPlanItems.$inferInsert)[] = [];

    content.meals.forEach((m, mi) => {
      const mealId = uuidv7();
      const optionTotals: Nutrients[] = [];
      m.options.forEach((o, oi) => {
        const optionId = uuidv7();
        const lineTotals: Nutrients[] = [];
        o.items.forEach((it, ii) => {
          const path = `meals.${mi}.options.${oi}.items.${ii}`;
          let grams: number | null = null;
          let nutrients: Nutrients | null = null;
          let portionId: string | null = null;
          if (it.foodId) {
            const food = foodMap.get(it.foodId);
            if (!food) {
              fields[`${path}.foodId`] = 'Ese alimento no existe.';
              return;
            }
            if (it.unit === 'portion') {
              const portion = it.portionId ? food.portions.get(it.portionId) : undefined;
              if (!portion) {
                fields[`${path}.portionId`] = 'Esa medida no es de este alimento.';
                return;
              }
              portionId = it.portionId!;
              grams = itemGrams(it.quantity, 'portion', portion.grams);
            } else {
              grams = itemGrams(it.quantity, it.unit);
            }
            if (grams != null) nutrients = itemNutrition(food, grams);
          }
          if (nutrients) lineTotals.push(nutrients);
          items.push({
            organizationId: orgId,
            id: uuidv7(),
            optionId,
            foodId: it.foodId ?? null,
            foodPortionId: portionId,
            description: it.description ?? null,
            quantity: it.quantity ?? null,
            unit: it.foodId ? (it.unit ?? null) : null,
            grams,
            energyKcal: nutrients?.energyKcal ?? null,
            proteinG: nutrients?.proteinG ?? null,
            carbsG: nutrients?.carbsG ?? null,
            fatG: nutrients?.fatG ?? null,
            sortOrder: ii,
          });
        });
        optionTotals.push(sumNutrients(lineTotals));
        options.push({ organizationId: orgId, id: optionId, mealId, label: o.label, notes: o.notes ?? null, sortOrder: oi });
      });
      const exchanges = m.exchanges as Record<string, number>;
      const energy = Object.keys(exchanges).length ? exchangeNutrition(exchanges, groups).energyKcal : (optionTotals[0]?.energyKcal ?? null);
      meals.push({
        organizationId: orgId,
        id: mealId,
        mealPlanId: planId,
        mealType: m.mealType,
        name: m.name,
        sortOrder: mi,
        scheduledTime: m.scheduledTime ?? null,
        daysOfWeek: m.daysOfWeek,
        energyKcal: energy || null,
        exchanges,
        instructions: m.instructions ?? null,
      });
    });
    if (Object.keys(fields).length) throw invalid(fields);

    // Los hijos de un borrador se reemplazan completos (las opciones y líneas caen en cascada).
    await tx.delete(mealPlanMeals).where(and(eq(mealPlanMeals.organizationId, orgId), eq(mealPlanMeals.mealPlanId, planId)));
    await tx.delete(mealPlanSupplements).where(and(eq(mealPlanSupplements.organizationId, orgId), eq(mealPlanSupplements.mealPlanId, planId)));
    if (meals.length) await tx.insert(mealPlanMeals).values(meals);
    if (options.length) await tx.insert(mealPlanOptions).values(options);
    if (items.length) await tx.insert(mealPlanItems).values(items);
    if (content.supplements.length) {
      await tx.insert(mealPlanSupplements).values(
        content.supplements.map((s, si) => ({
          organizationId: orgId,
          id: uuidv7(),
          mealPlanId: planId,
          name: s.name,
          dose: s.dose ?? null,
          timingNote: s.timingNote ?? null,
          scheduledTime: s.scheduledTime ?? null,
          daysOfWeek: s.daysOfWeek,
          sortOrder: si,
        })),
      );
    }
  }

  private header(content: MealPlanContent) {
    return {
      title: content.title,
      planType: content.planType,
      validFrom: content.validFrom ?? null,
      validTo: content.validTo ?? null,
      energyKcal: content.energyKcal ?? null,
      proteinG: content.proteinG ?? null,
      carbsG: content.carbsG ?? null,
      fatG: content.fatG ?? null,
      waterGoalMl: content.waterGoalMl ?? null,
      notes: content.notes ?? null,
    };
  }

  /** Plan del que se copia: una plantilla o un plan de un cliente que el actor atiende. */
  private async source(actor: Actor, fromId: string, clientId: string | null): Promise<MealPlan> {
    const row = await this.row(actor.orgId, fromId);
    if (!row) throw invalid({ fromId: 'No encontramos el plan o la plantilla de origen.' });
    if (row.clientId) {
      if (clientId && row.clientId !== clientId) throw invalid({ fromId: 'Ese plan es de otro cliente. Usá una plantilla.' });
      await this.clients.assertAccess(actor, row.clientId);
    }
    return this.load(actor.orgId, row);
  }

  async createForClient(actor: Actor, clientId: string, input: MealPlanCreate): Promise<MealPlan> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const from = input.fromId ? await this.source(actor, input.fromId, clientId) : null;
    const [{ next } = { next: 1 }] = await this.db
      .tx()
      .select({ next: sql<number>`coalesce(max(${mealPlans.version}), 0)::int + 1` })
      .from(mealPlans)
      .where(and(eq(mealPlans.organizationId, actor.orgId), eq(mealPlans.clientId, clientId)));
    const title = input.title ?? from?.title ?? 'Plan alimenticio';
    let content = from ? contentOf(from, title) : null;
    // Los suplementos de la plantilla o de la versión anterior van a «Medicamentos y suplementos» (D156).
    if (content?.supplements.length) {
      await this.records.adoptPlanSupplements(actor.orgId, clientId, content.supplements, actor.userId);
      content = { ...content, supplements: [] };
    }
    const [row] = await this.db
      .tx()
      .insert(mealPlans)
      .values({
        organizationId: actor.orgId,
        clientId,
        isTemplate: false,
        status: 'draft',
        version: next,
        basedOnPlanId: from?.id ?? null,
        createdBy: actor.userId,
        ...(content ? this.header(content) : { title }),
      })
      .returning();
    if (content) await this.writeContent(actor.orgId, row!.id, content);
    return this.loadForClient(actor.orgId, row!);
  }

  async saveForClient(actor: Actor, clientId: string, id: string, content: MealPlanContent): Promise<MealPlan> {
    const row = await this.clientPlanRow(actor, clientId, id, { writable: true });
    if (row.status !== 'draft') throw conflict('Este plan ya se publicó y no se cambia. Creá una versión nueva para corregirlo.');
    if (content.supplements.length) {
      await this.records.adoptPlanSupplements(actor.orgId, clientId, content.supplements, actor.userId);
      content = { ...content, supplements: [] };
    }
    await this.writeContent(actor.orgId, id, content);
    const [updated] = await this.db
      .tx()
      .update(mealPlans)
      .set(this.header(content))
      .where(and(eq(mealPlans.organizationId, actor.orgId), eq(mealPlans.id, id)))
      .returning();
    return this.loadForClient(actor.orgId, updated!);
  }

  /** Publica el borrador: queda vigente y el plan vigente anterior pasa al historial. */
  async publish(actor: Actor, clientId: string, id: string): Promise<MealPlan> {
    const row = await this.clientPlanRow(actor, clientId, id, { writable: true });
    if (row.status !== 'draft')
      throw conflict(row.status === 'active' ? 'Este plan ya está vigente.' : 'Un plan archivado no se publica. Creá una versión nueva.');
    const [hasMeal] = await this.db
      .tx()
      .select({ id: mealPlanMeals.id })
      .from(mealPlanMeals)
      .where(and(eq(mealPlanMeals.organizationId, actor.orgId), eq(mealPlanMeals.mealPlanId, id)))
      .limit(1);
    if (!hasMeal) throw invalid({ meals: 'Agregá al menos un tiempo de comida antes de publicar.' });

    const org = await this.organizations.getAccessInfo(actor.orgId);
    const today = todayIn(org?.timezone ?? 'America/Costa_Rica');
    const yesterday = addDays(today, -1);
    // El anterior termina ayer (o el día en que empezó, si empezó hoy). Va primero por el índice único de plan vigente.
    await this.db
      .tx()
      .update(mealPlans)
      .set({
        status: 'archived',
        archivedAt: sql`now()`,
        validTo: sql`CASE WHEN ${mealPlans.validTo} IS NULL OR ${mealPlans.validTo} > ${yesterday}::date
                          THEN greatest(coalesce(${mealPlans.validFrom}, ${yesterday}::date), ${yesterday}::date)
                          ELSE ${mealPlans.validTo} END`,
      })
      .where(and(eq(mealPlans.organizationId, actor.orgId), eq(mealPlans.clientId, clientId), eq(mealPlans.status, 'active')));
    const [updated] = await this.db
      .tx()
      .update(mealPlans)
      .set({ status: 'active', publishedAt: sql`now()`, validFrom: row.validFrom ?? today })
      .where(and(eq(mealPlans.organizationId, actor.orgId), eq(mealPlans.id, id)))
      .returning();
    await this.activeChanged(actor.orgId, clientId, true);
    return this.loadForClient(actor.orgId, updated!);
  }

  /** Archiva un plan vigente (el cliente queda sin plan) o descarta un borrador. */
  async archiveForClient(actor: Actor, clientId: string, id: string): Promise<MealPlan> {
    const row = await this.clientPlanRow(actor, clientId, id, { writable: true });
    if (row.status === 'archived') return this.loadForClient(actor.orgId, row);
    const [updated] = await this.db
      .tx()
      .update(mealPlans)
      .set({ status: 'archived', archivedAt: sql`now()` })
      .where(and(eq(mealPlans.organizationId, actor.orgId), eq(mealPlans.id, id)))
      .returning();
    if (row.status === 'active') await this.activeChanged(actor.orgId, clientId, false);
    return this.loadForClient(actor.orgId, updated!);
  }

  // ---------------------------------------------------------------------------
  // Plantillas
  // ---------------------------------------------------------------------------

  async createTemplate(actor: Actor, input: { title?: string | null; fromId?: string | null }): Promise<MealPlan> {
    const from = input.fromId ? await this.source(actor, input.fromId, null) : null;
    const title = input.title ?? from?.title ?? 'Plantilla';
    const content = from ? contentOf(from, title) : null;
    const [row] = await this.db
      .tx()
      .insert(mealPlans)
      .values({
        organizationId: actor.orgId,
        clientId: null,
        isTemplate: true,
        status: 'draft',
        basedOnPlanId: from?.id ?? null,
        createdBy: actor.userId,
        ...(content ? this.header(content) : { title }),
      })
      .returning();
    if (content) await this.writeContent(actor.orgId, row!.id, content);
    return this.load(actor.orgId, row!);
  }

  async saveAsTemplate(actor: Actor, clientId: string, id: string, input: SaveAsTemplateInput): Promise<MealPlan> {
    await this.clientPlanRow(actor, clientId, id);
    return this.createTemplate(actor, { title: input.title, fromId: id });
  }

  async saveTemplate(actor: Actor, id: string, content: MealPlanContent): Promise<MealPlan> {
    const row = await this.templateRow(actor, id);
    if (row.status === 'archived') throw conflict('La plantilla está archivada. Restaurala para editarla.');
    await this.writeContent(actor.orgId, id, content);
    const [updated] = await this.db
      .tx()
      .update(mealPlans)
      .set({ ...this.header(content), validFrom: null, validTo: null })
      .where(and(eq(mealPlans.organizationId, actor.orgId), eq(mealPlans.id, id)))
      .returning();
    return this.load(actor.orgId, updated!);
  }

  async setTemplateArchived(actor: Actor, id: string, archived: boolean): Promise<MealPlan> {
    await this.templateRow(actor, id);
    const [updated] = await this.db
      .tx()
      .update(mealPlans)
      .set(archived ? { status: 'archived', archivedAt: sql`now()` } : { status: 'draft', archivedAt: null })
      .where(and(eq(mealPlans.organizationId, actor.orgId), eq(mealPlans.id, id), eq(mealPlans.isTemplate, true)))
      .returning();
    return this.load(actor.orgId, updated!);
  }

  // ---------------------------------------------------------------------------
  // Para el checklist (entrega 6) y el portal
  // ---------------------------------------------------------------------------

  /**
   * Planes publicados del cliente que pudieron estar vigentes entre from y to
   * (fechas "AAAA-MM-DD"), del más reciente al más viejo. Uso interno: quien
   * llama ya verificó el acceso. Cuál cubre cada día lo decide el checklist.
   */
  async publishedBetween(orgId: string, clientId: string, from: string, to: string): Promise<PublishedPlanSpan[]> {
    const rows = await this.db
      .tx()
      .select({
        id: mealPlans.id,
        title: mealPlans.title,
        version: mealPlans.version,
        notes: mealPlans.notes,
        waterGoalMl: mealPlans.waterGoalMl,
        validFrom: mealPlans.validFrom,
        validTo: mealPlans.validTo,
        publishedAt: mealPlans.publishedAt,
        archivedAt: mealPlans.archivedAt,
      })
      .from(mealPlans)
      .where(
        and(
          eq(mealPlans.organizationId, orgId),
          eq(mealPlans.clientId, clientId),
          isNotNull(mealPlans.publishedAt),
          sql`coalesce(${mealPlans.validFrom}, ${mealPlans.publishedAt}::date) <= ${to}::date`,
          sql`(${mealPlans.validTo} IS NULL OR ${mealPlans.validTo} >= ${from}::date)`,
          sql`(${mealPlans.archivedAt} IS NULL OR ${mealPlans.archivedAt} >= ${from}::date - 1)`,
        ),
      )
      .orderBy(desc(mealPlans.publishedAt))
      .limit(CLIENT_PLANS_LIMIT);
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      version: r.version,
      notes: r.notes ?? null,
      waterGoalMl: r.waterGoalMl ?? null,
      validFrom: r.validFrom ?? r.publishedAt!.toISOString().slice(0, 10),
      validTo: r.validTo ?? null,
      archivedAt: r.archivedAt ?? null,
    }));
  }

  /** Un plan publicado del cliente, completo. Uso interno (checklist): quien llama ya verificó el acceso. */
  async loadPublished(orgId: string, clientId: string, planId: string): Promise<MealPlan | null> {
    const [row] = await this.db
      .tx()
      .select()
      .from(mealPlans)
      .where(and(eq(mealPlans.organizationId, orgId), eq(mealPlans.clientId, clientId), eq(mealPlans.id, planId), isNotNull(mealPlans.publishedAt)))
      .limit(1);
    return row ? this.load(orgId, row) : null;
  }

  /**
   * Qué días se planificó cada comida y cada suplemento de estos planes, en
   * dos consultas sin importar cuántos planes sean. Lo usa la adherencia para
   * los días en que el cliente no marcó nada.
   */
  async schedules(orgId: string, planIds: readonly string[]): Promise<Map<string, PlanSchedule>> {
    const result = new Map<string, PlanSchedule>(planIds.map((id) => [id, { mealDays: [], supplementDays: [] }]));
    if (!planIds.length) return result;
    const tx = this.db.tx();
    const meals = await tx
      .select({ planId: mealPlanMeals.mealPlanId, days: mealPlanMeals.daysOfWeek })
      .from(mealPlanMeals)
      .where(and(eq(mealPlanMeals.organizationId, orgId), inArray(mealPlanMeals.mealPlanId, [...planIds])));
    const supplements = await tx
      .select({ planId: mealPlanSupplements.mealPlanId, days: mealPlanSupplements.daysOfWeek })
      .from(mealPlanSupplements)
      .where(and(eq(mealPlanSupplements.organizationId, orgId), inArray(mealPlanSupplements.mealPlanId, [...planIds])));
    for (const m of meals) result.get(m.planId)?.mealDays.push(m.days);
    for (const s of supplements) result.get(s.planId)?.supplementDays.push(s.days);
    return result;
  }

  /** Plan vigente del cliente, si tiene. Uso interno: quien llama ya verificó el acceso. */
  async activeFor(orgId: string, clientId: string): Promise<MealPlan | null> {
    const [row] = await this.db
      .tx()
      .select()
      .from(mealPlans)
      .where(and(eq(mealPlans.organizationId, orgId), eq(mealPlans.clientId, clientId), eq(mealPlans.status, 'active'), isNotNull(mealPlans.clientId)))
      .limit(1);
    return row ? this.loadForClient(orgId, row) : null;
  }

  /**
   * Arranque (D144): si cada cliente tiene un plan vigente o al menos un
   * borrador. Uso interno: quien llama ya verificó el acceso.
   */
  async planStateByClient(orgId: string, clientIds: readonly string[]): Promise<Map<string, 'draft' | 'active'>> {
    const out = new Map<string, 'draft' | 'active'>();
    if (!clientIds.length) return out;
    const rows = await this.db
      .tx()
      .selectDistinct({ clientId: mealPlans.clientId, status: mealPlans.status })
      .from(mealPlans)
      .where(and(eq(mealPlans.organizationId, orgId), inArray(mealPlans.clientId, [...clientIds]), inArray(mealPlans.status, ['draft', 'active'])));
    for (const r of rows) if (r.clientId && (r.status === 'active' || !out.has(r.clientId))) out.set(r.clientId, r.status as 'draft' | 'active');
    return out;
  }
}
