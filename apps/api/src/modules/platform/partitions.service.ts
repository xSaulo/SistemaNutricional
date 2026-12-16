import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';

/** Tablas particionadas por mes y cuántos meses se crean por adelantado. */
const MONTHLY_TABLES = [{ table: 'checklist_entries', monthsAhead: 3 }] as const;
const EVERY_12_HOURS = 12 * 60 * 60 * 1000;

/**
 * Crea las particiones mensuales que vienen, al arrancar la API y dos veces
 * al día. Mientras no exista el trabajador de fondo (fase 2) lo hace la API
 * (D57). La función es idempotente, así que varias instancias no estorban.
 */
@Injectable()
export class PartitionsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(PartitionsService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly db: DatabaseService) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.ensure();
    this.timer = setInterval(() => void this.ensure(), EVERY_12_HOURS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async ensure(): Promise<void> {
    try {
      await this.db.asSystem(async (tx) => {
        for (const { table, monthsAhead } of MONTHLY_TABLES) {
          await tx.execute(sql`SELECT app.ensure_monthly_partitions(${table}::regclass, ${monthsAhead}::int)`);
        }
      });
    } catch (err) {
      this.logger.error(`No se pudieron crear las particiones mensuales: ${(err as Error).message}`);
    }
  }
}
