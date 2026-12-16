import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { jwtVerify, SignJWT } from 'jose';
import type { SessionKind } from '@sn/shared';
import { ENV, Env } from '../../config/env';
import type { AuthClaims } from '../context/request-context';

export type AccessTokenClaims = AuthClaims;

const ISSUER = 'sistema-nutricional';

/** Tokens de acceso (JWT corto) y tokens opacos (renovación, recuperación). */
@Injectable()
export class TokenService {
  private readonly key: Uint8Array;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.key = new TextEncoder().encode(env.JWT_SECRET);
  }

  get accessTtlSeconds(): number {
    return this.env.ACCESS_TOKEN_TTL_SECONDS;
  }

  async signAccess(claims: AccessTokenClaims): Promise<string> {
    return new SignJWT({
      org: claims.orgId,
      sid: claims.sessionId,
      knd: claims.kind,
      mid: claims.membershipId,
      cid: claims.clientId,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(claims.userId)
      .setIssuer(ISSUER)
      .setIssuedAt()
      .setExpirationTime(`${this.env.ACCESS_TOKEN_TTL_SECONDS}s`)
      .sign(this.key);
  }

  /** Devuelve los datos del token, o null si es inválido o venció. */
  async verifyAccess(token: string): Promise<AccessTokenClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, { issuer: ISSUER, algorithms: ['HS256'] });
      const kind = payload.knd as SessionKind;
      if (typeof payload.sub !== 'string' || typeof payload.org !== 'string' || typeof payload.sid !== 'string') return null;
      if (kind !== 'member' && kind !== 'client') return null;
      return {
        userId: payload.sub,
        orgId: payload.org,
        sessionId: payload.sid,
        kind,
        membershipId: typeof payload.mid === 'string' ? payload.mid : null,
        clientId: typeof payload.cid === 'string' ? payload.cid : null,
      };
    } catch {
      return null;
    }
  }

  /** Token opaco aleatorio (se entrega al navegador) y su hash (se guarda). */
  newOpaqueToken(): { token: string; hash: Buffer } {
    const token = randomBytes(32).toString('base64url');
    return { token, hash: this.hash(token) };
  }

  hash(token: string): Buffer {
    return createHash('sha256').update(token).digest();
  }
}
