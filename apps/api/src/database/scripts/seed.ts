import { loadEnvFile } from './load-env-file';
import { runSeeds } from '../migrator';

async function main() {
  loadEnvFile();
  const url = process.env.DATABASE_OWNER_URL;
  if (!url) throw new Error('Falta DATABASE_OWNER_URL.');
  const loaded = await runSeeds(url);
  console.log(`Catálogos cargados: ${loaded.join(', ') || 'ninguno'}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
