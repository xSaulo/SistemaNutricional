// Recalcula daily_adherence con el mismo servicio que usa la API (ChecklistService.recomputeDay),
// para que la historia cargada por SQL quede igual que si el cliente la hubiera marcado en el portal.
// Uso: node demo/recompute-adherence.cjs <orgId> <clientId>:<desde>:<hasta> ...
const path = require('node:path');
const fs = require('node:fs');
const apiDir = path.join(__dirname, '..', 'apps', 'api');
process.chdir(apiDir);
if (fs.existsSync('.env')) process.loadEnvFile('.env');
const req = (m) => require(require.resolve(m, { paths: [apiDir] }));
req('reflect-metadata');
const { NestFactory } = req('@nestjs/core');
const { AppModule } = require(path.join(apiDir, 'dist/src/app.module'));
const { ChecklistService } = require(path.join(apiDir, 'dist/src/modules/checklist/checklist.service'));
const { DatabaseService } = require(path.join(apiDir, 'dist/src/database/database.service'));

function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

(async () => {
  const [orgId, ...jobs] = process.argv.slice(2);
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    const db = app.get(DatabaseService);
    const checklist = app.get(ChecklistService);
    for (const job of jobs) {
      const [clientId, from, to] = job.split(':');
      let n = 0;
      for (let d = from; d <= to; d = addDays(d, 7)) {
        const end = addDays(d, 6) < to ? addDays(d, 6) : to;
        await db.asSystem(async () => {
          for (let x = d; x <= end; x = addDays(x, 1)) {
            await checklist.recomputeDay(orgId, clientId, x);
            n++;
          }
        }, { orgId });
      }
      console.log(`· adherencia recalculada: ${clientId} (${n} días)`);
    }
  } finally {
    await app.close();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
