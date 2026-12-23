import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../../app.module';
import { provisionOrganization } from './fixtures';
import { loadEnvFile } from './load-env-file';

/**
 * Datos de demostración para desarrollo local: la organización "demo" con
 * su dueña, una nutricionista y un cliente que ella atiende. Se puede correr
 * varias veces.
 */
const DEMO_PASSWORD = 'Demo12345!';

async function main() {
  loadEnvFile();
  if (process.env.NODE_ENV === 'production') throw new Error('Los datos de demostración no se cargan en producción.');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    await provisionOrganization(app, {
      slug: 'demo',
      name: 'Clínica Demo',
      owner: { email: 'duena@demo.test', firstName: 'Ana', lastName: 'Duarte', password: DEMO_PASSWORD },
      nutritionist: { email: 'nutri@demo.test', firstName: 'Laura', lastName: 'Mora', password: DEMO_PASSWORD },
      client: { email: 'cliente@demo.test', firstName: 'Carlos', lastName: 'Rojas', password: DEMO_PASSWORD },
      nutritionistAttendsClient: true,
    });
    console.log('Organización demo lista en http://demo.localhost:5173');
    console.log(`Cuentas (contraseña ${DEMO_PASSWORD}): duena@demo.test, nutri@demo.test, cliente@demo.test`);
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
