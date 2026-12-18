import { ChartLine, Dumbbell, Ellipsis, House, type LucideIcon, MessageCircle } from 'lucide-react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { cn } from '@/lib/cn';
import { NotificationBell } from '@/features/notifications/bell';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';
import { useUnreadMessages } from '@/features/messaging/queries';

/** Pantallas que se abren desde «Más»: con ellas abiertas, «Más» queda marcado. */
export const PORTAL_MORE_PATHS = ['/portal/mas', '/portal/cuestionario', '/portal/citas', '/portal/fotos', '/portal/guias', '/portal/datos', '/portal/avisos', '/portal/cuenta'];

type Tab = { to: string; label: string; icon: LucideIcon; end?: boolean; count?: number };

/** Marco del portal del cliente: pensado primero para el celular, con la barra abajo al alcance del pulgar (D138). */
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
      <header className="sticky top-0 z-10 bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-xl items-center gap-3 px-4">
          <OrganizationLogo className="size-9 rounded-xl" />
          <p className="min-w-0 flex-1 truncate font-display text-lg font-extrabold">{org.branding.displayName ?? org.name}</p>
          <NotificationBell to="/portal/avisos" />
        </div>
      </header>
      <main className="mx-auto max-w-xl px-4 pb-[calc(7.5rem+env(safe-area-inset-bottom))] pt-3">
        <Outlet />
      </main>
      {/* Barra flotante de tinta (D138): lo activo en lima, al alcance del pulgar. */}
      <nav aria-label="Secciones" className="fixed inset-x-0 bottom-0 z-20 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <ul className="mx-auto grid max-w-md grid-cols-5 gap-1 rounded-[1.75rem] bg-ink p-1.5 shadow-xl shadow-ink/25">
          {tabs.map((t) => (
            <li key={t.to}>
              <NavLink
                to={t.to}
                end={t.end}
                className={({ isActive }) => {
                  const active = isActive || (t.to === '/portal/mas' && inMore);
                  return cn(
                    'relative flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-[1.35rem] text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                    active ? 'bg-accent font-bold text-accent-foreground' : 'font-medium text-ink-muted hover:text-ink-foreground',
                  );
                }}
              >
                {({ isActive }) => (
                  <>
                    <t.icon aria-hidden className="size-5" strokeWidth={isActive || (t.to === '/portal/mas' && inMore) ? 2.3 : 1.9} />
                    {t.label}
                    {!!t.count && (
                      <span
                        className="absolute right-2 top-1.5 min-w-5 rounded-full bg-attention px-1 text-center text-[11px] font-bold leading-5 text-attention-foreground"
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
