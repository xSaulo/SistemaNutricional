import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { cn } from '@/lib/cn';
import { Button, buttonVariants } from '@/components/ui/button';
import { useLogout } from '@/features/auth/session';
import { NotificationBell } from '@/features/notifications/bell';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';
import { useUnreadMessages } from '@/features/messaging/queries';
import { ProfileSwitcher } from './profile-switcher';

/** Marco del portal del cliente: pensado primero para el celular. */
export function PortalShell() {
  const org = useOrganization();
  const logout = useLogout();
  const navigate = useNavigate();
  const unread = useUnreadMessages(true);
  return (
    <div className="min-h-dvh bg-muted">
      <header className="sticky top-0 z-10 border-b bg-card/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-xl items-center gap-3 px-4">
          <OrganizationLogo className="size-8" />
          <p className="min-w-0 flex-1 truncate font-semibold">{org.branding.displayName ?? org.name}</p>
          <NotificationBell to="/portal/avisos" />
          <ProfileSwitcher />
          <Link to="/portal/cuenta" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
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
        <nav className="mx-auto flex max-w-xl gap-1 overflow-x-auto px-4 sm:flex-wrap sm:overflow-visible" aria-label="Secciones">
          {[
            { to: '/portal', label: 'Mi día', end: true },
            { to: '/portal/entrenamiento', label: 'Entrenamiento', end: false },
            { to: '/portal/cuestionario', label: 'Cuestionario', end: false },
            { to: '/portal/avance', label: 'Mi avance', end: false },
            { to: '/portal/fotos', label: 'Mis fotos', end: false },
            { to: '/portal/mensajes', label: 'Mensajes', end: false, count: unread.data },
            { to: '/portal/citas', label: 'Citas', end: false },
            { to: '/portal/guias', label: 'Guías', end: false },
            { to: '/portal/datos', label: 'Mis datos', end: false },
          ].map((n: { to: string; label: string; end: boolean; count?: number }) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                cn('whitespace-nowrap border-b-2 px-3 py-2 text-sm', isActive ? 'border-primary font-medium' : 'border-transparent text-muted-foreground hover:text-foreground')
              }
            >
              {n.label}
              {!!n.count && (
                <span className="ml-1.5 rounded-full bg-primary px-1.5 text-xs text-primary-foreground" aria-label={`${n.count} sin leer`}>
                  {n.count > 99 ? '99+' : n.count}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-xl px-4 py-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        <Outlet />
      </main>
    </div>
  );
}
