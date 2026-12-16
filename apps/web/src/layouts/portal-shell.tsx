import { Outlet, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { useLogout } from '@/features/auth/session';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';
import { ProfileSwitcher } from './profile-switcher';

/** Marco del portal del cliente: pensado primero para el celular. */
export function PortalShell() {
  const org = useOrganization();
  const logout = useLogout();
  const navigate = useNavigate();
  return (
    <div className="min-h-dvh bg-muted">
      <header className="sticky top-0 z-10 border-b bg-card/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-xl items-center gap-3 px-4">
          <OrganizationLogo className="size-8" />
          <p className="min-w-0 flex-1 truncate font-semibold">{org.branding.displayName ?? org.name}</p>
          <ProfileSwitcher />
          <Button
            variant="ghost"
            size="sm"
            disabled={logout.isPending}
            onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/ingresar', { replace: true }) })}
          >
            Salir
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-xl px-4 py-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <Outlet />
      </main>
    </div>
  );
}
