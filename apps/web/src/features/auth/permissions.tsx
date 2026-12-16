import type { Permission } from '@sn/shared';
import type { ReactNode } from 'react';
import { useCurrentSession } from './require-session';

/**
 * ¿La sesión tiene este permiso? Solo decide qué se muestra: la API vuelve a
 * revisar cada permiso en cada petición.
 */
export function useCan(): (permission: Permission) => boolean {
  const session = useCurrentSession();
  return (permission) => session.permissions.includes(permission);
}

/** Muestra la pantalla solo con el permiso; si no, un aviso. */
export function RequirePermission({ permission, children }: { permission: Permission; children: ReactNode }) {
  const can = useCan();
  if (!can(permission)) return <p className="text-muted-foreground">Tu rol no tiene acceso a esta sección.</p>;
  return <>{children}</>;
}
