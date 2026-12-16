import { Injectable } from '@nestjs/common';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { TokenService } from '../../common/auth/token.service';
import { DatabaseService } from '../../database/database.service';
import { authTokens } from '../../database/schema';

type Purpose = 'email_verification' | 'password_reset' | 'invitation';

/** Tokens de un solo uso (recuperar contraseña, invitaciones). Se guarda solo el hash. */
@Injectable()
export class AuthTokensService {
  constructor(
    private readonly db: DatabaseService,
    private readonly tokens: TokenService,
  ) {}

  /** Crea un token nuevo y anula los anteriores sin usar del mismo propósito. */
  async issue(input: { userId: string; orgId: string; purpose: Purpose; ttlMinutes: number }): Promise<string> {
    const tx = this.db.tx();
    await tx
      .update(authTokens)
      .set({ usedAt: sql`now()` })
      .where(and(eq(authTokens.userId, input.userId), eq(authTokens.purpose, input.purpose), isNull(authTokens.usedAt)));
    const { token, hash } = this.tokens.newOpaqueToken();
    await tx.insert(authTokens).values({
      userId: input.userId,
      organizationId: input.orgId,
      purpose: input.purpose,
      tokenHash: hash,
      expiresAt: sql`now() + make_interval(mins => ${input.ttlMinutes})`,
    });
    return token;
  }

  /** Marca el token como usado y devuelve a quién pertenece; null si no sirve. */
  async consume(token: string, purpose: Purpose): Promise<{ userId: string; orgId: string | null } | null> {
    const [row] = await this.db
      .tx()
      .update(authTokens)
      .set({ usedAt: sql`now()` })
      .where(
        and(
          eq(authTokens.tokenHash, this.tokens.hash(token)),
          eq(authTokens.purpose, purpose),
          isNull(authTokens.usedAt),
          gt(authTokens.expiresAt, sql`now()`),
        ),
      )
      .returning({ userId: authTokens.userId, orgId: authTokens.organizationId });
    if (!row?.userId) return null;
    return { userId: row.userId, orgId: row.orgId };
  }
}
