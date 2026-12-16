import { sql } from 'drizzle-orm';
import { jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { inet } from './types';

export type AuditAction =
  | 'insert'
  | 'update'
  | 'delete'
  | 'read'
  | 'export'
  | 'login'
  | 'login_failed'
  | 'permission_change'
  | 'consent_change';

/** Bitácora de solo inserción (particionada por mes). */
export const auditLog = pgTable('audit_log', {
  organizationId: uuid('organization_id'),
  id: uuid('id').notNull().default(sql`app.uuid_v7()`),
  occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  actorUserId: uuid('actor_user_id'),
  actorType: text('actor_type').$type<'user' | 'client' | 'platform' | 'system'>().notNull().default('user'),
  action: text('action').$type<AuditAction>().notNull(),
  entityType: text('entity_type').notNull(),
  entityId: uuid('entity_id'),
  clientId: uuid('client_id'),
  changes: jsonb('changes'),
  ip: inet('ip'),
  userAgent: text('user_agent'),
  requestId: uuid('request_id'),
});
