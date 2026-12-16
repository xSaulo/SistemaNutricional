import { Injectable } from '@nestjs/common';
import { and, eq, isNull, ne } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';
import { clients } from '../../database/schema';

/**
 * Clientes (pacientes). En esta etapa solo lo necesario para el acceso al
 * portal; el expediente completo llega en su propio PR.
 */
@Injectable()
export class ClientsService {
  constructor(private readonly db: DatabaseService) {}

  /** Expediente del cliente con acceso al portal en esta organización (no archivado). */
  async findPortalClient(userId: string, orgId: string, clientId?: string | null): Promise<{ clientId: string } | null> {
    const conditions = [
      eq(clients.organizationId, orgId),
      eq(clients.userId, userId),
      isNull(clients.archivedAt),
      ne(clients.status, 'archived'),
    ];
    if (clientId) conditions.push(eq(clients.id, clientId));
    const [row] = await this.db
      .tx()
      .select({ clientId: clients.id })
      .from(clients)
      .where(and(...conditions))
      .limit(1);
    return row ?? null;
  }
}
