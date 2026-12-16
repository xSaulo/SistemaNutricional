import { trialDaysLeft } from '@sn/shared';
import { Outlet, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { useCurrentSession } from '@/features/auth/require-session';
import { useLogout } from '@/features/auth/session';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';
import { ProfileSwitcher } from './profile-switcher';

/** Marco del panel del equipo (nutricionistas, entrenadores, asistentes). */
export function AppShell() {
  const session = useCurrentSession();
  const org = useOrganization();
  const logout = useLogout();
  const navigate = useNavigate();
  const daysLeft = session.organization.status === 'trial' ? trialDaysLeft(session.organization.trialEndsAt) : null;

  return (
    <div className="min-h-dvh">
      {daysLeft !== null && (
        <div className="bg-accent px-4 py-2 text-center text-sm text-accent-foreground">
          {daysLeft === 1 ? 'Te queda 1 día de prueba gratis.' : `Te quedan ${daysLeft} días de prueba gratis.`}
        </div>
      )}
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4">
          <OrganizationLogo className="size-9" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{org.branding.displayName ?? org.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {session.user.firstName} {session.user.lastName} · {session.membership?.roleName}
            </p>
          </div>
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
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
