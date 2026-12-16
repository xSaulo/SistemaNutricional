import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** Carga el .env de la carpeta donde se corre (apps/api con pnpm), si existe. */
export function loadEnvFile(): void {
  const file = join(process.cwd(), '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}
