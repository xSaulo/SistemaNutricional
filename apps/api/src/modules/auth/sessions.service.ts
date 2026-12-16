import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { SessionKind } from '@sn/shared';
import { TokenService } from '../../common/auth/token.service';
import { ENV, Env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { userSessions } from '../../database/schema';

export interface StoredSession {
  id: string;
  userId: string;
  organizationId: string | null;
  sessionKind: SessionKind;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedBy: string | null;
}

/** Sesiones con token de renovación rotativo. Solo transacciones de sistema. */
@Injectable()
export class SessionsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly tokens: TokenService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async create(input: {
    userId: string;
    orgId: string;
    kind: SessionKind;
    userAgent?: string;
    ip?: string;
  }): Promise<{ id: string; refreshToken: string; expiresAt: Date }> {
    const { token, hash } = this.tokens.newOpaqueToken();
    const expiresAt = new Date(Date.now() + this.env.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
    const [row] = await this.db
      .tx()
      .insert(userSessions)
      .values({
        userId: input.userId,
        organizationId: input.orgId,
        sessionKind: input.kind,
        refreshTokenHash: hash,
        userAgent: input.userAgent?.slice(0, 400) ?? null,
        ip: input.ip ?? null,
        expiresAt,
      })
      .returning({ id: userSessions.id });
    return { id: row!.id, refreshToken: token, expiresAt };
  }

  async findByRefreshToken(token: string): Promise<StoredSession | null> {
    const [row] = await this.db
      .tx()
      .select({
        id: userSessions.id,
        userId: userSessions.userId,
        organizationId: userSessions.organizationId,
        sessionKind: userSessions.sessionKind,
        expiresAt: userSessions.expiresAt,
        revokedAt: userSessions.revokedAt,
        replacedBy: userSessions.replacedBy,
      })
      .from(userSessions)
      .where(eq(userSessions.refreshTokenHash, this.tokens.hash(token)))
      .limit(1);
    return row ?? null;
  }

  async markReplaced(oldId: string, newId: string): Promise<void> {
    await this.db
      .tx()
      .update(userSessions)
      .set({ revokedAt: sql`now()`, replacedBy: newId, lastUsedAt: sql`now()` })
      .where(eq(userSessions.id, oldId));
  }

  async revoke(id: string): Promise<void> {
    await this.db
      .tx()
      .update(userSessions)
      .set({ revokedAt: sql`now()` })
      .where(and(eq(userSessions.id, id), isNull(userSessions.revokedAt)));
  }

  async setKind(id: string, kind: SessionKind): Promise<void> {
    await this.db.tx().update(userSessions).set({ sessionKind: kind }).where(eq(userSessions.id, id));
  }

  /** Cierra todas las sesiones abiertas de la persona (cambio de contraseña o token robado). */
  async revokeAllForUser(userId: string): Promise<void> {
    await this.db
      .tx()
      .update(userSessions)
      .set({ revokedAt: sql`now()` })
      .where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt), gt(userSessions.expiresAt, sql`now()`)));
  }
}
