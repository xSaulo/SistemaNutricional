import { sql } from 'drizzle-orm';
import { boolean, date, integer, jsonb, numeric, pgTable, primaryKey, smallint, text, time, timestamp, uuid } from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const newId = sql`app.uuid_v7()`;
const num = (name: string) => numeric(name, { mode: 'number' });

/** Grupos de intercambio: globales (organization_id NULL) o ajustados por la organización. */
export const foodGroups = pgTable('food_groups', {
  id: uuid('id').primaryKey().default(newId),
  organizationId: uuid('organization_id'),
  code: text('code').notNull(),
  name: text('name').notNull(),
  exchangeKcal: num('exchange_kcal'),
  exchangeProteinG: num('exchange_protein_g'),
  exchangeCarbsG: num('exchange_carbs_g'),
  exchangeFatG: num('exchange_fat_g'),
  sortOrder: smallint('sort_order').notNull().default(0),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const foods = pgTable('foods', {
  id: uuid('id').primaryKey().default(newId),
  organizationId: uuid('organization_id'),
  foodGroupId: uuid('food_group_id'),
  name: text('name').notNull(),
  searchText: text('search_text').generatedAlwaysAs(sql`app.normalize_text(name)`),
  brand: text('brand'),
  source: text('source').notNull().default('custom'),
  sourceRef: text('source_ref'),
  kcal100g: num('kcal_100g'),
  protein100g: num('protein_g_100g'),
  carbs100g: num('carbs_g_100g'),
  fat100g: num('fat_g_100g'),
  fiber100g: num('fiber_g_100g'),
  sugar100g: num('sugar_g_100g'),
  sodiumMg100g: num('sodium_mg_100g'),
  nutrients: jsonb('nutrients').$type<Record<string, number>>().notNull().default({}),
  allergenCodes: text('allergen_codes')
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  isActive: boolean('is_active').notNull().default(true),
  createdBy: uuid('created_by'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const foodPortions = pgTable('food_portions', {
  id: uuid('id').primaryKey().default(newId),
  foodId: uuid('food_id').notNull(),
  organizationId: uuid('organization_id'),
  name: text('name').notNull(),
  grams: num('grams').notNull(),
  isDefault: boolean('is_default').notNull().default(false),
});

export const mealPlans = pgTable(
  'meal_plans',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    clientId: uuid('client_id'),
    isTemplate: boolean('is_template').notNull().default(false),
    title: text('title').notNull(),
    status: text('status').notNull().default('draft'),
    planType: text('plan_type').notNull().default('mixed'),
    validFrom: date('valid_from'),
    validTo: date('valid_to'),
    energyKcal: num('energy_kcal'),
    proteinG: num('protein_g'),
    carbsG: num('carbs_g'),
    fatG: num('fat_g'),
    waterGoalMl: integer('water_goal_ml'),
    notes: text('notes'),
    basedOnPlanId: uuid('based_on_plan_id'),
    version: integer('version').notNull().default(1),
    createdBy: uuid('created_by'),
    publishedAt: ts('published_at'),
    archivedAt: ts('archived_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const mealPlanMeals = pgTable(
  'meal_plan_meals',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    mealPlanId: uuid('meal_plan_id').notNull(),
    mealType: text('meal_type').notNull(),
    name: text('name').notNull(),
    sortOrder: smallint('sort_order').notNull().default(0),
    scheduledTime: time('scheduled_time'),
    daysOfWeek: smallint('days_of_week').notNull().default(127),
    energyKcal: num('energy_kcal'),
    exchanges: jsonb('exchanges').$type<Record<string, number>>().notNull().default({}),
    instructions: text('instructions'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const mealPlanOptions = pgTable(
  'meal_plan_options',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    mealId: uuid('meal_id').notNull(),
    label: text('label').notNull(),
    sortOrder: smallint('sort_order').notNull().default(0),
    notes: text('notes'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const mealPlanItems = pgTable(
  'meal_plan_items',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    optionId: uuid('option_id').notNull(),
    foodId: uuid('food_id'),
    foodPortionId: uuid('food_portion_id'),
    description: text('description'),
    quantity: num('quantity'),
    unit: text('unit'),
    grams: num('grams'),
    energyKcal: num('energy_kcal'),
    proteinG: num('protein_g'),
    carbsG: num('carbs_g'),
    fatG: num('fat_g'),
    sortOrder: smallint('sort_order').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const mealPlanSupplements = pgTable(
  'meal_plan_supplements',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    mealPlanId: uuid('meal_plan_id').notNull(),
    name: text('name').notNull(),
    dose: text('dose'),
    timingNote: text('timing_note'),
    scheduledTime: time('scheduled_time'),
    daysOfWeek: smallint('days_of_week').notNull().default(127),
    sortOrder: smallint('sort_order').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);
