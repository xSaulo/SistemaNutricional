import type { Permission, SessionKind } from '@sn/shared';
import type { AccessGrant } from '../../modules/auth/access.service';

/** Lo que dice el token de acceso. Lo fija el guard de autenticación. */
export interface AuthClaims {
  userId: string;
  orgId: string;
  sessionId: string;
  kind: SessionKind;
  membershipId: string | null;
  clientId: string | null;
}

/** Quién hace la petición, verificado contra la base en cada petición. */
export interface Actor extends AuthClaims {
  roleKey: string | null;
  permissions: ReadonlySet<Permission>;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
    auth?: AuthClaims;
    actor?: Actor;
    /** Acceso verificado en esta petición (lo usa /auth/me sin repetir consultas). */
    accessGrant?: AccessGrant;
    requestId?: string;
    }
  }
}
