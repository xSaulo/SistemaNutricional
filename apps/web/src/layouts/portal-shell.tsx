import { ChartLine, Dumbbell, Ellipsis, House, type LucideIcon, MessageCircle } from 'lucide-react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { cn } from '@/lib/cn';
import { NotificationBell } from '@/features/notifications/bell';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';
import { useUnreadMessages } from '@/features/messaging/queries';

/** Pantallas que se abren desde «Más»: con ellas abiertas, «Más» queda marcado. */
export const PORTAL_MORE_PATHS = ['/portal/mas', '/portal/cuestionario', '/portal/citas', '/portal/fotos', '/portal/guias', '/portal/datos', '/portal/avisos', '/portal/cuenta'];

type Tab = { to: string; label: string; icon: LucideIcon; end?: boolean; count?: number };

/** Marco del portal del cliente: pensado primero para el celular, con la barra abajo al alcance del pulgar (D136). */
export function PortalShell() {
  const org = useOrganization();
  const unread = useUnreadMessages(true);
  const { pathname } = useLocation();
  const inMore = PORTAL_MORE_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const tabs: Tab[] = [
    { to: '/portal', label: 'Mi día', icon: House, end: true },
    { to: '/portal/entrenamiento', label: 'Entreno', icon: Dumbbell },
    { to: '/portal/avance', label: 'Avance', icon: ChartLine },
    { to: '/portal/mensajes', label: 'Mensajes', icon: MessageCircle, count: unread.data },
    { to: '/portal/mas', label: 'Más', icon: Ellipsis },
  ];
  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-10 border-b bg-card/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-xl items-center gap-3 px-4">
          <OrganizationLogo className="size-8" />
          <p className="min-w-0 flex-1 truncate font-display font-bold">{org.branding.displayName ?? org.name}</p>
          <NotificationBell to="/portal/avisos" />
        </div>
      </header>
      <main className="mx-auto max-w-xl px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-5">
        <Outlet />
      </main>
      <nav
        aria-label="Secciones"
        className="fixed inset-x-0 bottom-0 z-20 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
      >
        <ul className="mx-auto grid max-w-xl grid-cols-5">
          {tabs.map((t) => (
            <li key={t.to}>
              <NavLink
                to={t.to}
                end={t.end}
                className={({ isActive }) => {
                  const active = isActive || (t.to === '/portal/mas' && inMore);
                  return cn(
                    'relative flex min-h-16 flex-col items-center justify-center gap-1 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                    active ? 'font-semibold text-primary' : 'text-muted-foreground hover:text-foreground',
                  );
                }}
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={cn(
                        'flex h-8 w-14 items-center justify-center rounded-full transition-colors',
                        (isActive || (t.to === '/portal/mas' && inMore)) && 'bg-secondary',
                      )}
                    >
                      <t.icon aria-hidden className="size-5" strokeWidth={1.9} />
                    </span>
                    {t.label}
                    {!!t.count && (
                      <span
                        className="absolute left-1/2 top-1.5 ml-2 min-w-5 rounded-full bg-primary px-1 text-center text-[11px] font-semibold leading-5 text-primary-foreground"
                        aria-label={`${t.count} sin leer`}
                      >
                        {t.count > 99 ? '99+' : t.count}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
