import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiUrl, TEST_DB } from './test-env';

/**
 * Segunda barrera: aunque un servicio olvide filtrar, la base no deja ver ni
 * escribir datos de otra organización. Corre con el mismo usuario de la API
 * (sn_api → SET ROLE sn_app), como en producción.
 */

// Tablas sin organization_id o de la plataforma que no llevan RLS de organización.
const PLATFORM_TABLES = new Set(['plans', 'specialties', 'users', 'user_sessions', 'auth_tokens', 'platform_staff']);

const ORG_A = '00000000-0000-7000-8000-0000000000a0';
const ORG_B = '00000000-0000-7000-8000-0000000000b0';
const CLIENT_A1 = '00000000-0000-7000-8000-0000000000a1';
const CLIENT_A2 = '00000000-0000-7000-8000-0000000000a2';
const CLIENT_B1 = '00000000-0000-7000-8000-0000000000b1';
const USER = '00000000-0000-7000-8000-0000000000f1';

describe('Aislamiento entre organizaciones (RLS)', () => {
  let pg: Client;

  /** Corre fn en una transacción con el contexto dado y la deshace al final. */
  async function as<T>(ctx: { org?: string; client?: string; role?: 'sn_app' | 'sn_system' }, fn: () => Promise<T>): Promise<T> {
    await pg.query('BEGIN');
    try {
      await pg.query(`SET LOCAL ROLE ${ctx.role ?? 'sn_app'}`);
      await pg.query(
        "SELECT set_config('app.org_id', $1, true), set_config('app.user_id', $2, true), set_config('app.client_id', $3, true)",
        [ctx.org ?? '', USER, ctx.client ?? ''],
      );
      return await fn();
    } finally {
      await pg.query('ROLLBACK');
    }
  }

  beforeAll(async () => {
    pg = new Client({ connectionString: apiUrl(TEST_DB) });
    await pg.connect();
    await pg.query('BEGIN');
    await pg.query('SET LOCAL ROLE sn_system');
    await pg.query(
      `INSERT INTO organizations (id, slug, name) VALUES ($1, 'rls-a', 'RLS A'), ($2, 'rls-b', 'RLS B') ON CONFLICT DO NOTHING`,
      [ORG_A, ORG_B],
    );
    await pg.query(
      `INSERT INTO clients (organization_id, id, code, first_name, last_name) VALUES
         ($1, $3, 'A-1', 'Ana', 'Uno'), ($1, $4, 'A-2', 'Ana', 'Dos'), ($2, $5, 'B-1', 'Beto', 'Uno')
       ON CONFLICT DO NOTHING`,
      [ORG_A, ORG_B, CLIENT_A1, CLIENT_A2, CLIENT_B1],
    );
    await pg.query('COMMIT');
  });

  afterAll(async () => {
    await pg?.end();
  });

  it('toda tabla con organization_id tiene RLS activado y forzado', async () => {
    const { rows } = await pg.query<{ table: string; rls: boolean; forced: boolean; policies: number }>(`
      SELECT c.relname AS table, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced,
             (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
      WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition
        AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'organization_id' AND NOT a.attisdropped)`);
    const missing = rows.filter((r) => !PLATFORM_TABLES.has(r.table) && (!r.rls || !r.forced || r.policies === 0)).map((r) => r.table);
    expect(missing).toEqual([]);
    expect(rows.length).toBeGreaterThan(30);
  });

  it('toda tabla con client_id tiene la barrera del portal', async () => {
    // client_scope (o sus variantes por operación), team_only o, en avisos, own_rows.
    const { rows } = await pg.query<{ table: string }>(`
      SELECT c.relname AS table
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
      WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition
        AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'client_id' AND NOT a.attisdropped)
        AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid
                         AND (p.polname LIKE 'client_scope%' OR p.polname IN ('team_only', 'own_rows')))`);
    expect(rows.map((r) => r.table)).toEqual([]);
  });

  it('una sesión del portal no ve las tablas del equipo ni la bitácora de otros', async () => {
    await as({ org: ORG_A, role: 'sn_system' }, async () => {
      await pg.query(
        `INSERT INTO leads (organization_id, id, full_name, email) VALUES ($1, '00000000-0000-7000-8000-0000000000c1', 'Interesada', 'i@x.test')`,
        [ORG_A],
      );
      await pg.query(
        `INSERT INTO audit_log (organization_id, action, entity_type, client_id) VALUES ($1, 'update', 'clients', $2), ($1, 'update', 'clients', $3)`,
        [ORG_A, CLIENT_A1, CLIENT_A2],
      );
      await pg.query('SET LOCAL ROLE sn_app');
      await pg.query("SELECT set_config('app.org_id', $1, true), set_config('app.user_id', $2, true)", [ORG_A, USER]);
      expect((await pg.query('SELECT count(*)::int AS n FROM leads')).rows[0].n).toBe(1);
      await pg.query("SELECT set_config('app.client_id', $1, true)", [CLIENT_A1]);
      expect((await pg.query('SELECT count(*)::int AS n FROM leads')).rows[0].n).toBe(0);
      const audit = await pg.query<{ client_id: string }>('SELECT client_id FROM audit_log');
      expect(new Set(audit.rows.map((r) => r.client_id))).toEqual(new Set([CLIENT_A1]));
      await expect(
        pg.query(`INSERT INTO leads (organization_id, id, full_name, email) VALUES ($1, '00000000-0000-7000-8000-0000000000c2', 'Otra', 'o@x.test')`, [ORG_A]),
      ).rejects.toThrow(/row-level security/);
    });
  });

  it('sin contexto de organización no se ve nada', async () => {
    const count = await as({}, async () => (await pg.query('SELECT count(*)::int AS n FROM clients')).rows[0].n);
    expect(count).toBe(0);
  });

  it('cada organización ve solo lo suyo', async () => {
    const codes = await as({ org: ORG_A }, async () => (await pg.query('SELECT code FROM clients ORDER BY code')).rows.map((r) => r.code));
    expect(codes).toEqual(['A-1', 'A-2']);
    const orgs = await as({ org: ORG_A }, async () => (await pg.query('SELECT slug FROM organizations')).rows.map((r) => r.slug));
    expect(orgs).toEqual(['rls-a']);
  });

  it('no deja escribir en otra organización', async () => {
    await expect(
      as({ org: ORG_A }, () =>
        pg.query(`INSERT INTO clients (organization_id, code, first_name, last_name) VALUES ($1, 'X', 'X', 'X')`, [ORG_B]),
      ),
    ).rejects.toThrow(/row-level security/);
    const updated = await as({ org: ORG_A }, async () => (await pg.query(`UPDATE clients SET city = 'X' WHERE id = $1`, [CLIENT_B1])).rowCount);
    expect(updated).toBe(0);
  });

  it('el cliente en su portal solo ve su propio expediente', async () => {
    const ids = await as({ org: ORG_A, client: CLIENT_A1 }, async () => (await pg.query('SELECT id FROM clients')).rows.map((r) => r.id));
    expect(ids).toEqual([CLIENT_A1]);
  });

  it('cada persona ve solo sus avisos, aunque sean de la misma organización', async () => {
    const OTHER_USER = '00000000-0000-7000-8000-0000000000f2';
    await as({ role: 'sn_system' }, async () => {
      await pg.query(
        `INSERT INTO notifications (organization_id, user_id, category, title, channel) VALUES ($1, $2, 'system', 'Mío', 'in_app'), ($1, $3, 'system', 'Ajeno', 'in_app')`,
        [ORG_A, USER, OTHER_USER],
      );
      // Dentro de la misma transacción de prueba (se deshace al final), ahora como la API.
      await pg.query('SET LOCAL ROLE sn_app');
      await pg.query("SELECT set_config('app.org_id', $1, true), set_config('app.user_id', $2, true)", [ORG_A, USER]);
      const { rows } = await pg.query(`SELECT title FROM notifications WHERE title IN ('Mío', 'Ajeno')`);
      expect(rows.map((r) => r.title)).toEqual(['Mío']);
      // Puede dejarle un aviso a otra persona de su organización, pero no leerlo ni marcarlo.
      await pg.query(`INSERT INTO notifications (organization_id, user_id, category, title, channel) VALUES ($1, $2, 'system', 'Para otro', 'in_app')`, [ORG_A, OTHER_USER]);
      const upd = await pg.query(`UPDATE notifications SET read_at = now() WHERE user_id = $1`, [OTHER_USER]);
      expect(upd.rowCount).toBe(0);
      await pg.query("SELECT set_config('app.org_id', $1, true)", [ORG_B]);
      expect((await pg.query(`SELECT 1 FROM notifications WHERE title = 'Mío'`)).rowCount).toBe(0);
    });
  });

  it('la API no puede leer contraseñas ni sesiones con el rol de las peticiones', async () => {
    await expect(as({ org: ORG_A }, () => pg.query('SELECT password_hash FROM users LIMIT 1'))).rejects.toThrow(/permission denied/);
    await expect(as({ org: ORG_A }, () => pg.query('SELECT 1 FROM user_sessions LIMIT 1'))).rejects.toThrow(/permission denied/);
    await expect(as({ org: ORG_A }, () => pg.query(`UPDATE organizations SET name = 'X'`))).rejects.toThrow(/permission denied/);
  });

  it('la bitácora no se puede cambiar ni borrar, ni siquiera sin RLS', async () => {
    await expect(as({ org: ORG_A }, () => pg.query('DELETE FROM audit_log'))).rejects.toThrow(/permission denied/);
    await expect(as({ role: 'sn_system' }, () => pg.query(`UPDATE audit_log SET action = 'x'`))).rejects.toThrow(/permission denied/);
  });

  it('fuera de una transacción con rol, la conexión de la API no tiene permisos', async () => {
    await expect(pg.query('SELECT 1 FROM clients LIMIT 1')).rejects.toThrow(/permission denied/);
  });
});
