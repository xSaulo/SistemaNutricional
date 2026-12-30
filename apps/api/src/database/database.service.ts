import { AsyncLocalStorage } from 'node:async_hooks';
import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { ENV, Env } from '../config/env';
import * as schema from './schema';

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Contexto de organización de una transacción: lo que leen las políticas RLS. */
export interface TenantContext {
  orgId: string;
  userId: string;
  /** Solo cuando quien navega es un cliente en su portal. */
  clientId?: string | null;
}

interface ActiveTx {
  tx: Tx;
  role: 'sn_app' | 'sn_system';
}

/**
 * Acceso a la base. Toda consulta corre dentro de una transacción que fija el
 * rol (sn_app con RLS o sn_system sin RLS) y el contexto de organización.
 * La conexión entra con sn_api, que no tiene permisos propios (NOINHERIT):
 * consultar fuera de estas transacciones falla.
 */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly pool: Pool;
  private readonly db: Db;
  private readonly als = new AsyncLocalStorage<ActiveTx>();

  constructor(@Inject(ENV) env: Env) {
    this.pool = new Pool({ connectionString: env.DATABASE_URL, max: env.DATABASE_POOL_MAX });
    this.db = drizzle(this.pool, { schema });
  }

  /** Transacción con RLS (rol sn_app) para una petición de una organización. */
  asTenant<T>(ctx: TenantContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql.raw("SET LOCAL ROLE sn_app; SET LOCAL statement_timeout = '5s'"));
      await tx.execute(
        sql`SELECT set_config('app.org_id', ${ctx.orgId}, true),
                   set_config('app.user_id', ${ctx.userId}, true),
                   set_config('app.client_id', ${ctx.clientId ?? ''}, true)`,
      );
      return this.als.run({ tx, role: 'sn_app' }, () => fn(tx));
    });
  }

  /**
   * Transacción sin RLS (rol sn_system). Solo para autenticación, el panel del
   * proveedor y el trabajador. Si se pasa contexto, se fija igual para que los
   * disparadores de auditoría registren quién hizo el cambio.
   */
  asSystem<T>(fn: (tx: Tx) => Promise<T>, ctx?: Partial<TenantContext>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql.raw("SET LOCAL ROLE sn_system; SET LOCAL statement_timeout = '10s'"));
      if (ctx) {
        await tx.execute(
          sql`SELECT set_config('app.org_id', ${ctx.orgId ?? ''}, true),
                     set_config('app.user_id', ${ctx.userId ?? ''}, true),
                     set_config('app.client_id', ${ctx.clientId ?? ''}, true)`,
        );
      }
      return this.als.run({ tx, role: 'sn_system' }, () => fn(tx));
    });
  }

  /**
   * La transacción de la petición en curso (la abre el interceptor de
   * organización). Los repositorios la usan en lugar de recibirla por parámetro.
   */
  tx(): Tx {
    const active = this.als.getStore();
    if (!active) {
      throw new Error('No hay una transacción activa: la consulta debe correr dentro de asTenant o asSystem.');
    }
    return active.tx;
  }

  /**
   * Corre fn dentro de un savepoint de la transacción activa. Si fn falla, se
   * deshace solo lo suyo (la transacción sigue sirviendo) y el error sigue.
   * Para lotes del trabajador: una fila mala no tumba a las demás.
   */
  async savepoint<T>(fn: () => Promise<T>): Promise<T> {
    const tx = this.tx();
    const name = sql.raw(`sp_${(this.savepoints = (this.savepoints + 1) % 1_000_000)}`);
    await tx.execute(sql`SAVEPOINT ${name}`);
    try {
      const out = await fn();
      await tx.execute(sql`RELEASE SAVEPOINT ${name}`);
      return out;
    } catch (err) {
      await tx.execute(sql`ROLLBACK TO SAVEPOINT ${name}`);
      throw err;
    }
  }

  private savepoints = 0;

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
