import { sql } from 'drizzle-orm';
import { boolean, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { DeviceReportExtracted, DeviceReportStatus } from '@sn/shared';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const deviceReportFormats = pgTable('device_report_formats', {
  id: uuid('id').primaryKey().default(sql`app.uuid_v7()`),
  organizationId: uuid('organization_id'),
  code: text('code').notNull(),
  vendor: text('vendor').notNull(),
  model: text('model').notNull(),
  parserKey: text('parser_key').notNull(),
  parserVersion: integer('parser_version').notNull().default(1),
  fieldMapping: jsonb('field_mapping').$type<Record<string, string>>().notNull().default({}),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const deviceReports = pgTable(
  'device_reports',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(sql`app.uuid_v7()`),
    clientId: uuid('client_id').notNull(),
    fileId: uuid('file_id').notNull(),
    formatId: uuid('format_id'),
    status: text('status').$type<DeviceReportStatus>().notNull().default('needs_review'),
    extracted: jsonb('extracted').$type<DeviceReportExtracted>(),
    measuredAt: ts('measured_at'),
    measurementSessionId: uuid('measurement_session_id'),
    error: text('error'),
    uploadedBy: uuid('uploaded_by'),
    reviewedBy: uuid('reviewed_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
    confirmedAt: ts('confirmed_at'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);
