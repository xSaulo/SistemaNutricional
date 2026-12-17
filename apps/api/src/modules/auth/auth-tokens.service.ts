import { Injectable } from '@nestjs/common';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { TokenService } from '../../common/auth/token.service';
import { DatabaseService } from '../../database/database.service';
import { authTokens } from '../../database/schema';

type Purpose = 'email_verification' | 'password_reset' | 'invitation' | 'mfa_challenge';

export interface TokenOwner {
  userId: string;
  orgId: string | null;
  payload: Record<string, unknown>;
}

/** Tokens de un solo uso (verificar correo, recuperar contraseña, invitaciones). Se guarda solo el hash. */
@Injectable()
export class AuthTokensService {
  constructor(
    private readonly db: DatabaseService,
    private readonly tokens: TokenService,
  ) {}

  /**
   * Crea un token nuevo y anula los anteriores sin usar del mismo propósito,
   * para la misma persona y organización (una invitación a otra organización
   * sigue vigente).
   */
  async issue(input: { userId: string; orgId: string; purpose: Purpose; ttlMinutes: number; payload?: Record<string, unknown> }): Promise<string> {
    const tx = this.db.tx();
    await tx
      .update(authTokens)
      .set({ usedAt: sql`now()` })
      .where(
        and(
          eq(authTokens.organizationId, input.orgId),
          eq(authTokens.userId, input.userId),
          eq(authTokens.purpose, input.purpose),
          isNull(authTokens.usedAt),
        ),
      );
    const { token, hash } = this.tokens.newOpaqueToken();
    await tx.insert(authTokens).values({
      userId: input.userId,
      organizationId: input.orgId,
      purpose: input.purpose,
      tokenHash: hash,
      payload: input.payload ?? {},
      expiresAt: sql`now() + make_interval(mins => ${input.ttlMinutes})`,
    });
    return token;
  }

  private valid(token: string, purpose: Purpose) {
    return and(
      eq(authTokens.tokenHash, this.tokens.hash(token)),
      eq(authTokens.purpose, purpose),
      isNull(authTokens.usedAt),
      gt(authTokens.expiresAt, sql`now()`),
    );
  }

  /** Lee un token vigente sin gastarlo (para mostrar la invitación antes de aceptarla). */
  async peek(token: string, purpose: Purpose): Promise<TokenOwner | null> {
    const [row] = await this.db
      .tx()
      .select({ userId: authTokens.userId, orgId: authTokens.organizationId, payload: authTokens.payload })
      .from(authTokens)
      .where(this.valid(token, purpose))
      .limit(1);
    if (!row?.userId) return null;
    return { userId: row.userId, orgId: row.orgId, payload: row.payload };
  }

  /** Marca el token como usado y devuelve a quién pertenece; null si no sirve. */
  async consume(token: string, purpose: Purpose): Promise<TokenOwner | null> {
    const [row] = await this.db
      .tx()
      .update(authTokens)
      .set({ usedAt: sql`now()` })
      .where(this.valid(token, purpose))
      .returning({ userId: authTokens.userId, orgId: authTokens.organizationId, payload: authTokens.payload });
    if (!row?.userId) return null;
    return { userId: row.userId, orgId: row.orgId, payload: row.payload };
  }
}
