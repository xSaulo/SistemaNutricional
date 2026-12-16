import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Client } from 'pg';

/** Carpeta db/ del repositorio (busca hacia arriba el pnpm-workspace.yaml). */
export function findDbDir(start = __dirname): string {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml')) && existsSync(join(dir, 'db'))) return join(dir, 'db');
    const parent = dirname(dir);
    if (parent === dir) throw new Error('No encontré la carpeta db/ del repositorio.');
    dir = parent;
  }
}

function sqlFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^\d{4}_.+\.sql$/.test(f))
    .sort();
}

export interface MigrationResult {
  applied: string[];
  skipped: number;
}

/**
 * Aplica las migraciones pendientes de db/migrations, cada una en su propia
 * transacción, en orden. Guarda el registro en sn_migrations.applied (esquema
 * aparte para que el rol de la app no lo vea). Un candado evita que dos
 * procesos migren a la vez. Si un archivo ya aplicado cambió, se detiene:
 * las migraciones en main no se editan.
 */
export async function runMigrations(ownerUrl: string, dbDir = findDbDir()): Promise<MigrationResult> {
  const client = new Client({ connectionString: ownerUrl });
  await client.connect();
  const applied: string[] = [];
  let skipped = 0;
  try {
    await client.query('SELECT pg_advisory_lock(7346001)');
    await client.query(`CREATE SCHEMA IF NOT EXISTS sn_migrations`);
    await client.query(`REVOKE ALL ON SCHEMA sn_migrations FROM PUBLIC`);
    await client.query(`CREATE TABLE IF NOT EXISTS sn_migrations.applied (
      version     text PRIMARY KEY,
      checksum    text NOT NULL,
      applied_at  timestamptz NOT NULL DEFAULT now()
    )`);
    const { rows } = await client.query<{ version: string; checksum: string }>(
      'SELECT version, checksum FROM sn_migrations.applied',
    );
    const done = new Map(rows.map((r) => [r.version, r.checksum]));

    for (const file of sqlFiles(join(dbDir, 'migrations'))) {
      const body = readFileSync(join(dbDir, 'migrations', file), 'utf8');
      const checksum = createHash('sha256').update(body).digest('hex');
      const prev = done.get(file);
      if (prev) {
        if (prev !== checksum) {
          throw new Error(`La migración ${file} cambió después de aplicarse. Creá una migración nueva en lugar de editarla.`);
        }
        skipped++;
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(body);
        await client.query('INSERT INTO sn_migrations.applied (version, checksum) VALUES ($1, $2)', [file, checksum]);
        await client.query('COMMIT');
        applied.push(file);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Falló la migración ${file}: ${(err as Error).message}`);
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(7346001)').catch(() => undefined);
    await client.end();
  }
  return { applied, skipped };
}

/**
 * Carga los catálogos de db/seeds (métricas, especialidades, plan de prueba...).
 * Cada archivo debe poder correrse varias veces sin duplicar (ON CONFLICT).
 */
export async function runSeeds(ownerUrl: string, dbDir = findDbDir()): Promise<string[]> {
  const client = new Client({ connectionString: ownerUrl });
  await client.connect();
  const loaded: string[] = [];
  try {
    for (const file of sqlFiles(join(dbDir, 'seeds'))) {
      const body = readFileSync(join(dbDir, 'seeds', file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(body);
        await client.query('COMMIT');
        loaded.push(file);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Falló el catálogo ${file}: ${(err as Error).message}`);
      }
    }
  } finally {
    await client.end();
  }
  return loaded;
}
