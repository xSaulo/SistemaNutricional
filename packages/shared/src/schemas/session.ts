import type { Permission } from '../permissions';
import type { SessionKind } from './auth';
import type { OrganizationStatus } from './organization';

export interface SessionUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
}

/** Lo que responde GET /api/auth/me: quién es, en qué organización y con qué perfil. */
export interface SessionInfo {
  user: SessionUser;
  organization: {
    id: string;
    slug: string;
    name: string;
    status: OrganizationStatus;
    trialEndsAt: string | null;
    /**
     * La prueba terminó o se suspendió por falta de pago: el dueño entra solo a
     * «Plan y pagos» para ponerse al día (D132). null = acceso normal.
     */
    restricted: 'trial_expired' | 'suspended' | null;
  };
  kind: SessionKind;
  /** Perfiles con los que la persona puede entrar a esta organización. */
  availableKinds: SessionKind[];
  membership: { id: string; roleKey: string; roleName: string } | null;
  client: { id: string } | null;
  permissions: Permission[];
}
