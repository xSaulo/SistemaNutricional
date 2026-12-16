import type { SessionInfo, SessionKind } from '@sn/shared';
import { createContext, useContext, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { FullPageMessage } from '@/components/full-page-message';
import { homeFor, useSession } from './session';

const SessionContext = createContext<SessionInfo | null>(null);

/** Protege una zona: sin sesión manda a ingresar; con otro perfil, a su inicio. */
export function RequireSession({ kind, children }: { kind: SessionKind; children: ReactNode }) {
  const session = useSession();
  const location = useLocation();
  if (session.isPending) return <FullPageMessage title="Cargando…" />;
  if (session.error) return <FullPageMessage title="No pudimos cargar tu sesión" description={session.error.message} />;
  if (!session.data) return <Navigate to="/ingresar" replace state={{ from: location.pathname }} />;
  if (session.data.kind !== kind) return <Navigate to={homeFor(session.data.kind)} replace />;
  return <SessionContext.Provider value={session.data}>{children}</SessionContext.Provider>;
}

export function useCurrentSession(): SessionInfo {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useCurrentSession fuera de RequireSession');
  return s;
}
