import { readFileSync } from 'node:fs';
import { Client } from 'pg';
import { importFoods, parseFoodCsv, SOURCE_PATTERN } from '../food-import';
import { loadEnvFile } from './load-env-file';

/**
 * Carga una tabla de composición de alimentos a la base de la plataforma:
 *   pnpm db:import:foods --fuente incap /ruta/fuera/del/repo/incap.csv
 * Ver las columnas en src/database/food-import.ts.
 */
async function main() {
  loadEnvFile();
  const args = process.argv.slice(2).filter((a) => a !== '--');
  const at = args.indexOf('--fuente');
  const source = at >= 0 ? args[at + 1] : undefined;
  const file = args.filter((_, i) => i !== at && i !== at + 1)[0];
  if (!source || !file) throw new Error('Uso: pnpm db:import:foods --fuente incap /ruta/al/archivo.csv');
  if (!SOURCE_PATTERN.test(source)) throw new Error('La fuente debe ser un nombre corto en minúsculas, por ejemplo incap.');
  const url = process.env.DATABASE_OWNER_URL;
  if (!url) throw new Error('Falta DATABASE_OWNER_URL.');

  const { rows, errors } = parseFoodCsv(readFileSync(file, 'utf8'));
  if (errors.length) {
    console.error(`El archivo tiene ${errors.length} problema(s); no se cargó nada:`);
    for (const e of errors.slice(0, 50)) console.error(`  ${e}`);
    if (errors.length > 50) console.error(`  … y ${errors.length - 50} más.`);
    process.exit(1);
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const { inserted, updated } = await importFoods(client, source, rows);
    console.log(`Fuente ${source}: ${inserted} alimentos nuevos y ${updated} actualizados.`);
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
