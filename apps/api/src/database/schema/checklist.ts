import { sql } from 'drizzle-orm';
import { boolean, date, integer, numeric, pgTable, primaryKey, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/** Casillas marcadas por el cliente. Particionada por mes en entry_date. */
export const checklistEntries = pgTable(
  'checklist_entries',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id')
      .notNull()
      .default(sql`app.uuid_v7()`),
    entryDate: date('entry_date', { mode: 'string' }).notNull(),
    clientId: uuid('client_id').notNull(),
    itemType: text('item_type').notNull(),
    refId: uuid('ref_id'),
    planId: uuid('plan_id'),
    status: text('status').notNull().default('done'),
    mealOptionId: uuid('meal_option_id'),
    quantityMl: integer('quantity_ml'),
    note: text('note'),
    recordedAt: ts('recorded_at').notNull().defaultNow(),
    recordedBy: uuid('recorded_by'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.entryDate, t.id] })],
);

/** Resumen diario de adherencia: una fila por cliente por día. */
export const dailyAdherence = pgTable(
  'daily_adherence',
  {
    organizationId: uuid('organization_id').notNull(),
    clientId: uuid('client_id').notNull(),
    day: date('day', { mode: 'string' }).notNull(),
    mealPlanId: uuid('meal_plan_id'),
    routineId: uuid('routine_id'),
    mealsPlanned: smallint('meals_planned').notNull().default(0),
    mealsDone: smallint('meals_done').notNull().default(0),
    supplementsPlanned: smallint('supplements_planned').notNull().default(0),
    supplementsDone: smallint('supplements_done').notNull().default(0),
    waterGoalMl: integer('water_goal_ml').notNull().default(0),
    waterMl: integer('water_ml').notNull().default(0),
    workoutsPlanned: smallint('workouts_planned').notNull().default(0),
    workoutsDone: smallint('workouts_done').notNull().default(0),
    scorePct: numeric('score_pct', { mode: 'number' }),
    scoreFormula: text('score_formula'),
    isClosed: boolean('is_closed').notNull().default(false),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.clientId, t.day] })],
);
