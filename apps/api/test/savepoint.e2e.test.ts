import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseService } from '../src/database/database.service';
import { createTestApp } from './app';

/** Lotes del trabajador: una fila que falla se deshace sola y la transacción sigue. */
describe('savepoint', () => {
  let app: INestApplication;
  let db: DatabaseService;

  beforeAll(async () => {
    app = await createTestApp();
    db = app.get(DatabaseService);
  });
  afterAll(async () => {
    await app?.close();
  });

  it('deshace solo lo que falló y deja seguir la transacción', async () => {
    const out = await db.asSystem(async (tx) => {
      await tx.execute(sql`CREATE TEMP TABLE sp_prueba (n int) ON COMMIT DROP`);
      await db.savepoint(() => tx.execute(sql`INSERT INTO sp_prueba VALUES (1)`));
      await expect(
        db.savepoint(async () => {
          await tx.execute(sql`INSERT INTO sp_prueba VALUES (2)`);
          await tx.execute(sql`SELECT 1 / 0`);
        }),
      ).rejects.toThrow();
      await db.savepoint(() => tx.execute(sql`INSERT INTO sp_prueba VALUES (3)`));
      const { rows } = await tx.execute<{ n: number }>(sql`SELECT n FROM sp_prueba ORDER BY n`);
      return rows.map((r) => r.n);
    });
    expect(out).toEqual([1, 3]);
  });
});
