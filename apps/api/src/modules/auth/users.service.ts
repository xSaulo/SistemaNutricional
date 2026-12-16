import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { SessionUser } from '@sn/shared';
import { DatabaseService } from '../../database/database.service';
import { users } from '../../database/schema';

/** Columnas que el rol sn_app puede leer (nunca password_hash). */
const profileColumns = {
  id: users.id,
  email: users.email,
  firstName: users.firstName,
  lastName: users.lastName,
  status: users.status,
};

export interface UserCredentials {
  id: string;
  status: 'active' | 'locked' | 'disabled';
  passwordHash: string | null;
  failedLoginCount: number;
  lockedUntil: Date | null;
}

/** Cuentas de acceso. Las credenciales solo se leen en transacciones de sistema. */
@Injectable()
export class UsersService {
  constructor(private readonly db: DatabaseService) {}

  async getProfile(userId: string): Promise<(SessionUser & { status: string }) | null> {
    const [row] = await this.db.tx().select(profileColumns).from(users).where(eq(users.id, userId)).limit(1);
    return row ?? null;
  }

  /** Solo en transacción de sistema (lee password_hash). */
  async findCredentialsByEmail(email: string): Promise<UserCredentials | null> {
    const [row] = await this.db
      .tx()
      .select({
        id: users.id,
        status: users.status,
        passwordHash: users.passwordHash,
        failedLoginCount: users.failedLoginCount,
        lockedUntil: users.lockedUntil,
      })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    return row ?? null;
  }

  async findIdByEmail(email: string): Promise<string | null> {
    const [row] = await this.db.tx().select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    return row?.id ?? null;
  }

  async create(input: { email: string; firstName: string; lastName: string; passwordHash?: string | null }): Promise<string> {
    const [row] = await this.db
      .tx()
      .insert(users)
      .values({
        email: input.email,
        firstName: input.firstName,
        lastName: input.lastName,
        passwordHash: input.passwordHash ?? null,
      })
      .returning({ id: users.id });
    return row!.id;
  }

  /** Registra un intento fallido y bloquea la cuenta al llegar al máximo. Devuelve si quedó bloqueada. */
  async recordFailedLogin(userId: string, maxAttempts: number, lockMinutes: number): Promise<boolean> {
    const [row] = await this.db
      .tx()
      .update(users)
      .set({
        failedLoginCount: sql`CASE WHEN ${users.failedLoginCount} + 1 >= ${maxAttempts} THEN 0 ELSE ${users.failedLoginCount} + 1 END`,
        lockedUntil: sql`CASE WHEN ${users.failedLoginCount} + 1 >= ${maxAttempts} THEN now() + make_interval(mins => ${lockMinutes}) ELSE ${users.lockedUntil} END`,
      })
      .where(eq(users.id, userId))
      .returning({ lockedUntil: users.lockedUntil });
    return !!row?.lockedUntil && row.lockedUntil.getTime() > Date.now();
  }

  async recordSuccessfulLogin(userId: string): Promise<void> {
    await this.db
      .tx()
      .update(users)
      .set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: sql`now()` })
      .where(eq(users.id, userId));
  }

  /** Cambia la contraseña, desbloquea la cuenta y da por verificado el correo. */
  async setPassword(userId: string, passwordHash: string): Promise<void> {
    await this.db
      .tx()
      .update(users)
      .set({
        passwordHash,
        failedLoginCount: 0,
        lockedUntil: null,
        emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())`,
      })
      .where(eq(users.id, userId));
  }
}
