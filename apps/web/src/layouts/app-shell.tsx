import { trialDaysLeft } from '@sn/shared';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { useCan } from '@/features/auth/permissions';
import { cn } from '@/lib/cn';
import { Button, buttonVariants } from '@/components/ui/button';
import { useCurrentSession } from '@/features/auth/require-session';
import { useLogout } from '@/features/auth/session';
import { NotificationBell } from '@/features/notifications/bell';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';
import { useUnreadMessages } from '@/features/messaging/queries';
import { useDataRequestCount } from '@/features/privacy/queries';
import { useNewLeadCount } from '@/features/site/queries';
import { ProfileSwitcher } from './profile-switcher';

/** Marco del panel del equipo (nutricionistas, entrenadores, asistentes). */
export function AppShell() {
  const session = useCurrentSession();
  const org = useOrganization();
  const logout = useLogout();
  const navigate = useNavigate();
  const can = useCan();
  const requests = useDataRequestCount(can('privacy.manage'));
  const unread = useUnreadMessages(false, can('messages.manage'));
  const newLeads = useNewLeadCount(can('leads.manage'));
  const nav = [
    { to: '/app', label: 'Inicio', end: true, show: true },
    { to: '/app/clientes', label: 'Clientes', show: can('clients.read') },
    { to: '/app/mensajes', label: 'Mensajes', show: can('messages.manage'), count: unread.data },
    { to: '/app/plantillas', label: 'Plantillas', show: can('nutrition.plans.read') },
    { to: '/app/alimentos', label: 'Alimentos', show: can('nutrition.plans.read') },
    { to: '/app/rutinas', label: 'Rutinas', show: can('training.routines.read') },
    { to: '/app/ejercicios', label: 'Ejercicios', show: can('training.routines.read') },
    { to: '/app/cuestionarios', label: 'Cuestionarios', show: can('questionnaires.read') },
    { to: '/app/agenda', label: 'Agenda', show: can('appointments.manage') },
    { to: '/app/interesados', label: 'Interesados', show: can('leads.manage'), count: newLeads.data },
    { to: '/app/guias', label: 'Guías', show: true },
    { to: '/app/reportes', label: 'Reportes', show: can('clients.read') && (can('measurements.read') || can('adherence.read') || can('questionnaires.read')) },
    { to: '/app/solicitudes', label: 'Solicitudes', show: can('privacy.manage'), count: requests.data?.open },
    { to: '/app/equipo', label: 'Equipo', show: can('members.read') },
    { to: '/app/configuracion', label: 'Configuración', show: can('organization.manage') || can('roles.manage') },
  ].filter((n) => n.show);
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
          <NotificationBell to="/app/avisos" />
          <ProfileSwitcher />
          <Link to="/app/cuenta" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
            Mi cuenta
          </Link>
          <Button
            variant="ghost"
            size="sm"
            disabled={logout.isPending}
            onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/ingresar', { replace: true }) })}
          >
            Salir
          </Button>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4" aria-label="Secciones">
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                cn(
                  'whitespace-nowrap border-b-2 px-3 py-2 text-sm',
                  isActive ? 'border-primary font-medium' : 'border-transparent text-muted-foreground hover:text-foreground',
                )
              }
            >
              {n.label}
              {'count' in n && !!n.count && (
                <span className="ml-1.5 rounded-full bg-primary px-1.5 text-xs text-primary-foreground" aria-label={n.to === '/app/mensajes' ? `${n.count} sin leer` : n.to === '/app/interesados' ? `${n.count} nuevas` : `${n.count} abiertas`}>
                  {n.count > 99 ? '99+' : n.count}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
