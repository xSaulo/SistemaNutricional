import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import { ALL_PERMISSIONS, exerciseListQuerySchema, routineContentSchema } from '@sn/shared';
import { AppModule } from '../../app.module';
import type { Actor } from '../../common/context/request-context';
import { ExercisesService } from '../../modules/training/exercises.service';
import { RoutinesService } from '../../modules/training/routines.service';
import { DatabaseService } from '../database.service';
import { provisionOrganization } from './fixtures';
import { loadEnvFile } from './load-env-file';

/**
 * Datos de demostración para desarrollo local: la organización "demo" con
 * su dueña, una nutricionista, un entrenador y un cliente que ambos atienden. Se puede correr
 * varias veces.
 */
const DEMO_PASSWORD = 'Demo12345!';

/** Una rutina base para que el entrenador tenga qué asignar (D158). No toca nada si ya hay plantillas. */
async function seedRoutineTemplate(app: INestApplicationContext, orgId: string, userId: string) {
  const routines = app.get(RoutinesService);
  const exercises = app.get(ExercisesService);
  const actor: Actor = { userId, orgId, sessionId: '', kind: 'member', membershipId: null, clientId: null, roleKey: 'owner', permissions: new Set(ALL_PERMISSIONS) };
  await app.get(DatabaseService).asTenant({ orgId, userId }, async () => {
    if ((await routines.listTemplates(actor, false)).length || (await routines.listTemplates(actor, true)).length) return;
    const line = async (name: string, sets: number, reps: string) => {
      const found = (await exercises.list(actor, exerciseListQuerySchema.parse({ q: name, limit: 50 }))).items.find((e) => e.name === name);
      return found ? [{ exerciseId: found.id, sets, reps, restSeconds: 90 }] : [];
    };
    const template = await routines.createTemplate(actor, { name: 'Fuerza cuerpo completo' });
    await routines.saveTemplate(
      actor,
      template.id,
      routineContentSchema.parse({
        name: 'Fuerza cuerpo completo',
        goal: 'Ganar fuerza general',
        sessions: [
          { name: 'Día A · Pierna y core', daysOfWeek: 0b0010001, exercises: [...(await line('Sentadilla con barra', 3, '8-10')), ...(await line('Plancha', 3, '30 s'))] },
          { name: 'Día B · Tren superior', daysOfWeek: 0b0000100, exercises: [...(await line('Press de banca con barra', 3, '8-10')), ...(await line('Plancha', 3, '30 s'))] },
        ],
      }),
    );
  });
}

async function main() {
  loadEnvFile();
  if (process.env.NODE_ENV === 'production') throw new Error('Los datos de demostración no se cargan en producción.');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    const demo = await provisionOrganization(app, {
      slug: 'demo',
      name: 'Clínica Demo',
      owner: { email: 'duena@demo.test', firstName: 'Ana', lastName: 'Duarte', password: DEMO_PASSWORD },
      nutritionist: { email: 'nutri@demo.test', firstName: 'Laura', lastName: 'Mora', password: DEMO_PASSWORD },
      trainer: { email: 'entrenador@demo.test', firstName: 'Diego', lastName: 'Vargas', password: DEMO_PASSWORD },
      client: { email: 'cliente@demo.test', firstName: 'Carlos', lastName: 'Rojas', password: DEMO_PASSWORD },
      nutritionistAttendsClient: true,
    });
    await seedRoutineTemplate(app, demo.orgId, demo.ownerId);
    console.log('Organización demo lista en http://demo.localhost:5173');
    console.log(`Cuentas (contraseña ${DEMO_PASSWORD}): duena@demo.test, nutri@demo.test, entrenador@demo.test, cliente@demo.test`);
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
