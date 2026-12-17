import { Injectable } from '@nestjs/common';
import { MFA_RULES, type MfaEnrollment } from '@sn/shared';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { randomInt } from 'node:crypto';
import { newTotpSecret, otpauthUrl, verifyTotp } from '../../common/auth/totp';
import { TokenService } from '../../common/auth/token.service';
import { FieldCryptoService } from '../../common/crypto/field-crypto.service';
import { DatabaseService } from '../../database/database.service';
import { userMfaFactors, userMfaRecoveryCodes } from '../../database/schema';
import { UsersService } from './users.service';

/** Letras y números sin los que se confunden (0/o, 1/l/i). */
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function newRecoveryCode(): string {
  let out = '';
  for (let i = 0; i < 10; i++) out += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
  return `${out.slice(0, 5)}-${out.slice(5)}`;
}

export type MfaMethod = 'totp' | 'recovery';

/**
 * Segundo factor de una cuenta: el secreto de la app autenticadora (cifrado) y
 * los códigos de recuperación (solo el hash). Las tablas son de la cuenta, no
 * de una organización, así que todo corre en una transacción de sistema activa.
 */
@Injectable()
export class MfaService {
  constructor(
    private readonly db: DatabaseService,
    private readonly crypto: FieldCryptoService,
    private readonly tokens: TokenService,
    private readonly users: UsersService,
  ) {}

  private recoveryHash(code: string): Buffer {
    return this.tokens.hash(`mfa-recovery:${code.toLowerCase().replace(/[\s-]/g, '')}`);
  }

  private async factor(userId: string) {
    const [row] = await this.db.tx().select().from(userMfaFactors).where(eq(userMfaFactors.userId, userId)).limit(1);
    return row ?? null;
  }

  async status(userId: string): Promise<{ enabled: boolean; confirmedAt: Date | null; recoveryCodesLeft: number }> {
    const factor = await this.factor(userId);
    const [codes] = await this.db
      .tx()
      .select({ n: sql<number>`count(*)::int` })
      .from(userMfaRecoveryCodes)
      .where(and(eq(userMfaRecoveryCodes.userId, userId), isNull(userMfaRecoveryCodes.usedAt)));
    return { enabled: !!factor?.confirmedAt, confirmedAt: factor?.confirmedAt ?? null, recoveryCodesLeft: factor?.confirmedAt ? (codes?.n ?? 0) : 0 };
  }

  /**
   * Empieza a configurarlo: un secreto nuevo, todavía sin confirmar (reemplaza
   * uno anterior sin confirmar). Devuelve null si ya está activo.
   */
  async startEnrollment(userId: string, account: string, issuer: string): Promise<MfaEnrollment | null> {
    const current = await this.factor(userId);
    if (current?.confirmedAt) return null;
    const secret = newTotpSecret();
    const secretEnc = this.crypto.encrypt(secret);
    if (current) {
      await this.db.tx().update(userMfaFactors).set({ secretEnc, lastUsedStep: null, createdAt: sql`now()` }).where(eq(userMfaFactors.id, current.id));
    } else {
      await this.db.tx().insert(userMfaFactors).values({ userId, secretEnc });
    }
    return { secret, otpauthUrl: otpauthUrl({ secret, issuer, account }) };
  }

  /** Confirma el secreto con un código de la app; lo activa y devuelve los códigos de recuperación. */
  async confirmEnrollment(userId: string, code: string): Promise<string[] | null> {
    const factor = await this.factor(userId);
    if (!factor || factor.confirmedAt) return null;
    const step = verifyTotp(this.crypto.decrypt(factor.secretEnc), code);
    if (step === null) return null;
    await this.db
      .tx()
      .update(userMfaFactors)
      .set({ confirmedAt: sql`now()`, lastUsedStep: step, lastUsedAt: sql`now()` })
      .where(eq(userMfaFactors.id, factor.id));
    await this.users.setMfaEnabled(userId, true);
    return this.regenerateRecoveryCodes(userId);
  }

  /** Revisa un código de la app o de recuperación (que se gasta). */
  async verify(userId: string, code: string): Promise<MfaMethod | null> {
    const factor = await this.factor(userId);
    if (!factor?.confirmedAt) return null;
    const clean = code.trim().toLowerCase().replace(/\s+/g, '');
    if (/^\d{6}$/.test(clean)) {
      const step = verifyTotp(this.crypto.decrypt(factor.secretEnc), clean, { afterStep: factor.lastUsedStep });
      if (step === null) return null;
      // Condición sobre el paso anterior: dos peticiones con el mismo código no pasan las dos.
      const updated = await this.db
        .tx()
        .update(userMfaFactors)
        .set({ lastUsedStep: step, lastUsedAt: sql`now()` })
        .where(and(eq(userMfaFactors.id, factor.id), sql`coalesce(${userMfaFactors.lastUsedStep}, -1) < ${step}`))
        .returning({ id: userMfaFactors.id });
      return updated.length ? 'totp' : null;
    }
    const used = await this.db
      .tx()
      .update(userMfaRecoveryCodes)
      .set({ usedAt: sql`now()` })
      .where(and(eq(userMfaRecoveryCodes.userId, userId), eq(userMfaRecoveryCodes.codeHash, this.recoveryHash(clean)), isNull(userMfaRecoveryCodes.usedAt)))
      .returning({ id: userMfaRecoveryCodes.id });
    return used.length ? 'recovery' : null;
  }

  /** Códigos de recuperación nuevos; los anteriores dejan de servir. */
  async regenerateRecoveryCodes(userId: string): Promise<string[]> {
    await this.db.tx().delete(userMfaRecoveryCodes).where(eq(userMfaRecoveryCodes.userId, userId));
    const codes = Array.from({ length: MFA_RULES.recoveryCodes }, newRecoveryCode);
    await this.db
      .tx()
      .insert(userMfaRecoveryCodes)
      .values(codes.map((c) => ({ userId, codeHash: this.recoveryHash(c) })));
    return codes;
  }

  /** Quita el segundo factor de la cuenta. */
  async disable(userId: string): Promise<void> {
    await this.db.tx().delete(userMfaRecoveryCodes).where(eq(userMfaRecoveryCodes.userId, userId));
    await this.db.tx().delete(userMfaFactors).where(eq(userMfaFactors.userId, userId));
    await this.users.setMfaEnabled(userId, false);
  }

  async isEnabled(userId: string): Promise<boolean> {
    const [row] = await this.db
      .tx()
      .select({ id: userMfaFactors.id })
      .from(userMfaFactors)
      .where(and(eq(userMfaFactors.userId, userId), isNotNull(userMfaFactors.confirmedAt)))
      .limit(1);
    return !!row;
  }
}
