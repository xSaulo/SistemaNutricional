import { Injectable } from '@nestjs/common';
import { and, asc, eq, gte, inArray, sql } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';
import { auditLog, AuditAction } from '../../database/schema';

export interface AuditEntry {
  organizationId: string | null;
  actorUserId: string | null;
  actorType?: 'user' | 'client' | 'platform' | 'system';
  action: AuditAction;
  entityType: string;
  entityId?: string | null;
  clientId?: string | null;
  changes?: Record<string, unknown> | null;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

/**
 * Bitácora de accesos. Los cambios en tablas clínicas los registran los
 * disparadores de la base; aquí se registran accesos (ingresos, intentos
 * fallidos, lecturas de expediente, exportaciones). Nunca guarda contraseñas
 * ni datos de salud en "changes".
 */
@Injectable()
export class AuditService {
  constructor(private readonly db: DatabaseService) {}

  async record(entry: AuditEntry): Promise<void> {
    await this.db
      .tx()
      .insert(auditLog)
      .values({
        organizationId: entry.organizationId,
        actorUserId: entry.actorUserId,
        actorType: entry.actorType ?? 'user',
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        clientId: entry.clientId ?? null,
        changes: entry.changes ?? null,
        ip: entry.ip ?? null,
        userAgent: entry.userAgent?.slice(0, 400) ?? null,
        requestId: entry.requestId ?? null,
      });
  }

  /**
   * Cambios de la bitácora sobre un cliente en una ventana de tiempo, en orden
   * (registro de la consulta, D157). Usa audit_log_client_idx. Sin lecturas.
   */
  async clientChanges(
    orgId: string,
    clientId: string,
    from: Date,
    /** Hasta cuándo, incluido; como texto de timestamptz para no perder los microsegundos. */
    to: Date | string,
    entityTypes: readonly string[],
    limit = 300,
  ): Promise<
    Array<{ at: string; actorUserId: string | null; actorType: string; action: string; entityType: string; entityId: string | null; changes: Record<string, unknown> | null }>
  > {
    const rows = await this.db
      .tx()
      .select({
        occurredAt: auditLog.occurredAt,
        actorUserId: auditLog.actorUserId,
        actorType: auditLog.actorType,
        action: auditLog.action,
        entityType: auditLog.entityType,
        entityId: auditLog.entityId,
        changes: auditLog.changes,
      })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.organizationId, orgId),
          eq(auditLog.clientId, clientId),
          gte(auditLog.occurredAt, from),
          sql`${auditLog.occurredAt} <= ${typeof to === 'string' ? to : to.toISOString()}::timestamptz`,
          inArray(auditLog.action, ['insert', 'update', 'delete']),
          inArray(auditLog.entityType, [...entityTypes]),
        ),
      )
      .orderBy(asc(auditLog.occurredAt), asc(auditLog.id))
      .limit(limit);
    return rows.map((r) => ({
      at: r.occurredAt.toISOString(),
      actorUserId: r.actorUserId,
      actorType: r.actorType,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      changes: (r.changes as Record<string, unknown> | null) ?? null,
    }));
  }
}
