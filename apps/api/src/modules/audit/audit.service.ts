import { Injectable } from '@nestjs/common';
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
}
