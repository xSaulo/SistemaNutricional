import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { findDbDir, runMigrations, runSeeds } from '../src/database/migrator';
import { ownerUrl, TEST_DB } from './test-env';

/**
 * Crea de cero la base de pruebas (los roles son del clúster y se reutilizan),
 * corre las migraciones y los catálogos. Necesita Postgres corriendo
 * (docker compose up -d postgres).
 */
export default async function setup(): Promise<void> {
  const admin = new Client({ connectionString: ownerUrl('postgres') });
  await admin.connect();
  try {
    await admin.query(readFileSync(join(findDbDir(), 'docker', 'init-roles.sql'), 'utf8'));
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${TEST_DB}`);
  } finally {
    await admin.end();
  }
  await runMigrations(ownerUrl(TEST_DB));
  await runSeeds(ownerUrl(TEST_DB));
}
