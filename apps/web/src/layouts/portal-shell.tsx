import { Dumbbell, House, type LucideIcon, MessageCircle, Salad } from 'lucide-react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { cn } from '@/lib/cn';
import { NotificationBell } from '@/features/notifications/bell';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';
import { useUnreadMessages } from '@/features/messaging/queries';

/** Pantallas que se abren desde los accesos del inicio: con ellas abiertas, «Inicio» queda marcado (D163). */
export const PORTAL_HOME_PATHS = ['/portal/avance', '/portal/cuestionario', '/portal/citas', '/portal/fotos', '/portal/guias', '/portal/datos', '/portal/avisos', '/portal/cuenta'];

type Tab = { to: string; label: string; icon: LucideIcon; end?: boolean; count?: number };

/** Marco del portal del cliente: pensado primero para el celular, con la barra abajo al alcance del pulgar (D141). */
export function PortalShell() {
  const org = useOrganization();
  const unread = useUnreadMessages(true);
  const { pathname } = useLocation();
  const inHome = PORTAL_HOME_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  // Las cuatro principales (D163); lo demás está en los accesos del inicio.
  const tabs: Tab[] = [
    { to: '/portal', label: 'Inicio', icon: House, end: true },
    { to: '/portal/dieta', label: 'Dieta', icon: Salad },
    { to: '/portal/entrenamiento', label: 'Entrenamiento', icon: Dumbbell },
    { to: '/portal/mensajes', label: 'Mensajes', icon: MessageCircle, count: unread.data },
  ];
  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-10 border-b bg-card/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-xl items-center gap-3 px-4">
          <OrganizationLogo className="size-9 text-sm" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate font-semibold">{org.branding.displayName ?? org.name}</p>
            <p className="truncate text-xs text-muted-foreground">Tu portal</p>
          </div>
          <NotificationBell to="/portal/avisos" />
        </div>
      </header>
      <main className="mx-auto max-w-xl px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-4">
        <div key={pathname} className="animate-enter">
          <Outlet />
        </div>
      </main>
      {/* Barra blanca abajo (D141): lo activo en verde, al alcance del pulgar. */}
      <nav aria-label="Secciones" className="fixed inset-x-0 bottom-0 z-20 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <ul className="mx-auto grid max-w-md grid-cols-4 gap-1 px-2 py-1.5">
          {tabs.map((t) => (
            <li key={t.to}>
              <NavLink
                to={t.to}
                end={t.end}
                className={({ isActive }) => {
                  const active = isActive || (t.to === '/portal' && inHome);
                  return cn(
                    'group relative flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                    active ? 'font-semibold text-primary' : 'font-medium text-muted-foreground hover:text-foreground',
                  );
                }}
              >
                {({ isActive }) => (
                  <>
                    <span className={cn('grid h-7 w-12 place-items-center rounded-full transition-colors', (isActive || (t.to === '/portal' && inHome)) && 'bg-secondary')}>
                      <t.icon aria-hidden className="size-5" strokeWidth={isActive || (t.to === '/portal' && inHome) ? 2.3 : 1.9} />
                    </span>
                    {t.label}
                    {!!t.count && (
                      <span
                        className="absolute right-2 top-0.5 min-w-5 rounded-full bg-attention px-1 text-center text-[11px] font-semibold leading-5 text-attention-foreground ring-2 ring-card"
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
