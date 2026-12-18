import { sql } from 'drizzle-orm';
import { date, integer, jsonb, numeric, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const newId = sql`app.uuid_v7()`;

/** Cada pedido a la IA (o intento bloqueado). No guarda el contenido. */
export const aiRequests = pgTable(
  'ai_requests',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    createdAt: ts('created_at').notNull().defaultNow(),
    userId: uuid('user_id'),
    clientId: uuid('client_id'),
    feature: text('feature').$type<'record_summary' | 'restriction_check' | 'progress_summary' | 'plan_assist'>().notNull(),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    costUsd: numeric('cost_usd', { precision: 10, scale: 6 }),
    latencyMs: integer('latency_ms'),
    status: text('status').$type<'ok' | 'error' | 'blocked_no_consent' | 'blocked_limit' | 'refused'>().notNull(),
    error: text('error'),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);

/** Borradores de la IA que revisa el profesional. */
export const aiSummaries = pgTable(
  'ai_summaries',
  {
    organizationId: uuid('organization_id').notNull(),
    id: uuid('id').notNull().default(newId),
    clientId: uuid('client_id').notNull(),
    feature: text('feature').$type<'record_summary' | 'restriction_check' | 'progress_summary' | 'plan_assist'>().notNull(),
    status: text('status').$type<'draft' | 'reviewed' | 'discarded'>().notNull().default('draft'),
    periodFrom: date('period_from'),
    periodTo: date('period_to'),
    generatedMd: text('generated_md').notNull(),
    contentMd: text('content_md').notNull(),
    sourceRefs: jsonb('source_refs').$type<string[]>().notNull().default([]),
    aiRequestId: uuid('ai_request_id').notNull(),
    model: text('model').notNull(),
    createdBy: uuid('created_by'),
    reviewedBy: uuid('reviewed_by'),
    reviewedAt: ts('reviewed_at'),
    discardedBy: uuid('discarded_by'),
    discardedAt: ts('discarded_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.id] })],
);
