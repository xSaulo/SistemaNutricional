import { loadEnvFile } from './load-env-file';
import { runMigrations } from '../migrator';

async function main() {
  loadEnvFile();
  const url = process.env.DATABASE_OWNER_URL;
  if (!url) throw new Error('Falta DATABASE_OWNER_URL (el dueño de las tablas corre las migraciones).');
  const { applied, skipped } = await runMigrations(url);
  console.log(applied.length ? `Migraciones aplicadas: ${applied.join(', ')}` : 'La base ya estaba al día.');
  if (skipped) console.log(`${skipped} ya aplicadas antes.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
