import { sql } from 'drizzle-orm';
import { boolean, jsonb, numeric, pgTable, primaryKey, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/** Catálogo de mediciones: global (organization_id NULL) o propio de la organización. */
export const metricDefinitions = pgTable('metric_definitions', {
  id: uuid('id')
    .primaryKey()
    .default(sql`app.uuid_v7()`),
  organizationId: uuid('organization_id'),
  code: text('code').notNull(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  unit: text('unit').notNull(),
  decimals: smallint('decimals').notNull().default(1),
  minValue: numeric('min_value', { mode: 'number' }),
  maxValue: numeric('max_value', { mode: 'number' }),
  isCalculated: boolean('is_calculated').notNull().default(false),
  formulaCode: text('formula_code'),
  displayOrder: smallint('display_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const measurementSessions = pgTable(
  'measurement_sessions',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id')
      .notNull()
      .default(sql`app.uuid_v7()`),
    clientId: uuid('client_id').notNull(),
    membershipId: uuid('membership_id'),
    consultationId: uuid('consultation_id'),
    measuredAt: ts('measured_at').notNull(),
    source: text('source').notNull().default('manual'),
    deviceReportId: uuid('device_report_id'),
    formulaSetVersion: text('formula_set_version').notNull().default('1'),
    notes: text('notes'),
    customFields: jsonb('custom_fields').$type<Record<string, unknown>>().notNull().default({}),
    createdBy: uuid('created_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

export const measurementValues = pgTable(
  'measurement_values',
  {
    organizationId: uuid('organization_id').notNull(),
    sessionId: uuid('session_id').notNull(),
    metricId: uuid('metric_id').notNull(),
    clientId: uuid('client_id').notNull(),
    measuredAt: ts('measured_at').notNull(),
    value: numeric('value', { precision: 12, scale: 4, mode: 'number' }).notNull(),
    isCalculated: boolean('is_calculated').notNull().default(false),
    formulaCode: text('formula_code'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.sessionId, t.metricId] })],
);
