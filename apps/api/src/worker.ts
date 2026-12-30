import 'reflect-metadata';
import { loadEnvFile } from './database/scripts/load-env-file';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { PgBoss } from 'pg-boss';
import { AppModule } from './app.module';
import { ENV, Env } from './config/env';
import { PartitionsService } from './database/partitions.service';
import { AppointmentsService } from './modules/appointments/appointments.service';
import { DispatchService } from './modules/notifications/dispatch.service';
import { PrivacyService } from './modules/privacy/privacy.service';
import { QuestionnairesService } from './modules/questionnaires/questionnaires.service';
import { RemindersService } from './modules/reminders/reminders.service';
import { SiteService } from './modules/site/site.service';
import { safeErrorSummary } from './common/http/db-errors';
import { UsersService } from './modules/auth/users.service';

/** Cada minuto: cuestionarios, recordatorios, citas y exportaciones de datos, y luego el envío de avisos. */
const MINUTE_QUEUE = 'cada-minuto';
/** Cola del cobro de mensualidades, retirada con D139: se quita su horario al arrancar. */
const RETIRED_HOURLY_QUEUE = 'cada-hora';
/** Una vez al día: particiones mensuales que vienen y exportaciones vencidas. */
const DAILY_QUEUE = 'cada-dia';

/**
 * Trabajador de fondo (D77). Usa los mismos servicios que la API, pero sin
 * servidor HTTP. La cola es pg-boss sobre la misma base, en el esquema
 * `pgboss` (lo crea la migración 0009) y con su propio grupo de conexiones
 * que toma el rol sn_system. Cada trabajo recorre todas las organizaciones
 * con SKIP LOCKED, así que se pueden correr varias copias sin mandar dos
 * veces lo mismo.
 */
async function main(): Promise<void> {
  loadEnvFile();
  const logger = new Logger('Trabajador');
  const app = await NestFactory.createApplicationContext(AppModule, { bufferLogs: false });
  const env = app.get<Env>(ENV);
  const questionnaires = app.get(QuestionnairesService);
  const reminders = app.get(RemindersService);
  const appointments = app.get(AppointmentsService);
  const dispatch = app.get(DispatchService);
  const partitions = app.get(PartitionsService);
  const privacy = app.get(PrivacyService);
  const site = app.get(SiteService);
  const users = app.get(UsersService);

  const pool = new Pool({ connectionString: env.DATABASE_URL, max: env.JOBS_POOL_MAX, options: '-c role=sn_system' });
  const boss = new PgBoss({ db: { executeSql: (text: string, values?: unknown[]) => pool.query(text, values) }, schema: 'pgboss', createSchema: false });
  boss.on('error', (err: Error) => logger.error(`Cola: ${safeErrorSummary(err)}`));
  await boss.start();

  // Una sola corrida a la vez por cola: si una vuelta tarda más de un minuto, la siguiente espera.
  await boss.createQueue(MINUTE_QUEUE, { policy: 'exclusive', retryLimit: 0, expireInSeconds: 15 * 60 });
  await boss.createQueue(DAILY_QUEUE, { policy: 'exclusive', retryLimit: 2, expireInSeconds: 15 * 60 });
  await boss.schedule(MINUTE_QUEUE, '* * * * *');
  // El cobro dentro del sistema se retiró (D139): una base que ya tenía la cola la deja sin horario ni trabajos.
  if ((await boss.getQueues([RETIRED_HOURLY_QUEUE])).length) {
    await boss.unschedule(RETIRED_HOURLY_QUEUE);
    await boss.deleteQueue(RETIRED_HOURLY_QUEUE);
  }
  await boss.schedule(DAILY_QUEUE, '15 3 * * *');

  await boss.work(MINUTE_QUEUE, async () => {
    const now = new Date();
    const steps: [string, () => Promise<number>][] = [
      ['cuestionarios', () => questionnaires.sendDue(now)],
      ['recordatorios', () => reminders.fireDue(now)],
      ['citas', () => appointments.remindDue(now)],
      ['exportaciones', () => privacy.processExports(now)],
      ['avisos', () => dispatch.dispatchDue()],
    ];
    for (const [name, run] of steps) {
      try {
        const n = await run();
        if (n) logger.log(`${name}: ${n}`);
      } catch (err) {
        // Un paso que falla no detiene los demás; la próxima vuelta lo reintenta.
        logger.error(`${name}: ${safeErrorSummary(err)}`);
      }
    }
  });
  await boss.work(DAILY_QUEUE, async () => {
    await partitions.ensure();
    const expired = await privacy.expireExports();
    if (expired) logger.log(`exportaciones vencidas: ${expired}`);
    const purged = await site.purgeStale();
    if (purged) logger.log(`solicitudes del sitio borradas: ${purged}`);
    const failures = await users.purgeLoginFailures();
    if (failures) logger.log(`intentos de ingreso viejos borrados: ${failures}`);
  });

  logger.log('Listo: cuestionarios, recordatorios, citas, exportaciones y avisos cada minuto.');

  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.log(`Deteniendo (${signal})…`);
    await boss.stop({ graceful: true, timeout: 30_000 });
    await pool.end();
    await app.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void stop('SIGTERM'));
  process.on('SIGINT', () => void stop('SIGINT'));
}

void main();
