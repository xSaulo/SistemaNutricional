import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DatabaseService } from './database.service';
import { safeErrorSummary } from '../common/http/db-errors';

/** Tablas particionadas por mes (crecen sin fin). */
const PARTITIONED_TABLES = ['checklist_entries', 'audit_log', 'notifications', 'messages'] as const;
const DAY_MS = 86_400_000;

/**
 * Mantiene creadas las particiones de los próximos 3 meses. Corre al arrancar
 * la API y el trabajador, y luego una vez al día. La función es idempotente,
 * así que varias instancias no estorban (D57).
 */
@Injectable()
export class PartitionsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Particiones');
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly db: DatabaseService) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.ensure();
    this.timer = setInterval(() => void this.ensure(), DAY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async ensure(): Promise<void> {
    try {
      await this.db.asSystem(async (tx) => {
        for (const table of PARTITIONED_TABLES) {
          await tx.execute(sql`SELECT app.ensure_monthly_partitions(${table}::regclass, 3)`);
        }
      });
    } catch (err) {
      this.logger.error(`No se pudieron crear las particiones: ${safeErrorSummary(err)}`);
    }
  }
}
