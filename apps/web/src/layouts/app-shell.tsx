import { trialDaysLeft } from '@sn/shared';
import {
  Activity,
  Apple,
  BookOpen,
  CalendarDays,
  ChartColumn,
  CircleUser,
  ClipboardCheck,
  ClipboardList,
  Dumbbell,
  House,
  Inbox,
  LogOut,
  type LucideIcon,
  Menu,
  MessageCircle,
  Settings,
  ShieldCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useCan } from '@/features/auth/permissions';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Initials } from '@/components/ui/avatar';
import { useCurrentSession } from '@/features/auth/require-session';
import { useLogout } from '@/features/auth/session';
import { NotificationBell } from '@/features/notifications/bell';
import { OrganizationLogo, useOrganization } from '@/features/organization/organization';
import { useUnreadMessages } from '@/features/messaging/queries';
import { useDataRequestCount } from '@/features/privacy/queries';
import { useNewLeadCount } from '@/features/site/queries';
import { BillingSettingsPage } from '@/pages/settings/billing';
import { ProfileSwitcher } from './profile-switcher';

const PLAN_URL = '/app/configuracion/plan';

/** Marco del panel del equipo (nutricionistas, entrenadores, asistentes). */
export function AppShell() {
  const session = useCurrentSession();
  // La prueba terminó o se suspendió por falta de pago: el dueño solo ve «Plan y pagos» (D132).
  if (session.organization.restricted) return <RestrictedShell />;
  return <FullShell />;
}

function LogoutButton() {
  const logout = useLogout();
  const navigate = useNavigate();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={logout.isPending}
      onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/ingresar', { replace: true }) })}
    >
      Salir
    </Button>
  );
}

/** Marco mínimo mientras el acceso está detenido: sin contadores ni menú, que la API no responde. */
function RestrictedShell() {
  const session = useCurrentSession();
  const org = useOrganization();
  return (
    <div className="min-h-dvh">
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 max-w-3xl items-center gap-3 px-4">
          <OrganizationLogo className="size-9" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{org.branding.displayName ?? org.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {session.user.firstName} {session.user.lastName}
            </p>
          </div>
          <LogoutButton />
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-6">
        <h1 className="text-2xl font-bold">Plan y pagos</h1>
        <BillingSettingsPage />
      </main>
    </div>
  );
}

type NavItem = { to: string; label: string; icon: LucideIcon; end?: boolean; show: boolean; count?: number; countLabel?: string };

/** Menú lateral agrupado (D136): lo de todos los días, la biblioteca y la clínica. */
function useNavGroups(): Array<{ title: string; items: NavItem[] }> {
  const can = useCan();
  const requests = useDataRequestCount(can('privacy.manage'));
  const unread = useUnreadMessages(false, can('messages.manage'));
  const newLeads = useNewLeadCount(can('leads.manage'));
  const groups: Array<{ title: string; items: NavItem[] }> = [
    {
      title: 'Día a día',
      items: [
        { to: '/app', label: 'Inicio', icon: House, end: true, show: true },
        { to: '/app/clientes', label: 'Clientes', icon: Users, show: can('clients.read') },
        { to: '/app/mensajes', label: 'Mensajes', icon: MessageCircle, show: can('messages.manage'), count: unread.data, countLabel: 'sin leer' },
        { to: '/app/agenda', label: 'Agenda', icon: CalendarDays, show: can('appointments.manage') },
        { to: '/app/interesados', label: 'Interesados', icon: Inbox, show: can('leads.manage'), count: newLeads.data, countLabel: 'nuevas' },
      ],
    },
    {
      title: 'Biblioteca',
      items: [
        { to: '/app/plantillas', label: 'Plantillas', icon: ClipboardList, show: can('nutrition.plans.read') },
        { to: '/app/alimentos', label: 'Alimentos', icon: Apple, show: can('nutrition.plans.read') },
        { to: '/app/rutinas', label: 'Rutinas', icon: Dumbbell, show: can('training.routines.read') },
        { to: '/app/ejercicios', label: 'Ejercicios', icon: Activity, show: can('training.routines.read') },
        { to: '/app/cuestionarios', label: 'Cuestionarios', icon: ClipboardCheck, show: can('questionnaires.read') },
        { to: '/app/guias', label: 'Guías', icon: BookOpen, show: true },
      ],
    },
    {
      title: 'Clínica',
      items: [
        { to: '/app/reportes', label: 'Reportes', icon: ChartColumn, show: can('clients.read') && (can('measurements.read') || can('adherence.read') || can('questionnaires.read')) },
        { to: '/app/solicitudes', label: 'Solicitudes', icon: ShieldCheck, show: can('privacy.manage'), count: requests.data?.open, countLabel: 'abiertas' },
        { to: '/app/equipo', label: 'Equipo', icon: UserCog, show: can('members.read') },
        { to: '/app/configuracion', label: 'Configuración', icon: Settings, show: can('organization.manage') || can('roles.manage') || can('billing.manage') },
      ],
    },
  ];
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => i.show) })).filter((g) => g.items.length > 0);
}

/** Contenido del menú lateral: el mismo en la computadora y en el panel que se abre en el celular. */
function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const session = useCurrentSession();
  const org = useOrganization();
  const groups = useNavGroups();
  const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-foreground';
  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex items-center gap-3 px-4 py-4">
        <OrganizationLogo className="size-10 ring-1 ring-sidebar-foreground/30" />
        <p className="min-w-0 flex-1 truncate font-display text-lg font-bold">{org.branding.displayName ?? org.name}</p>
      </div>
      <nav aria-label="Secciones" className="flex-1 space-y-3 overflow-y-auto px-3 pb-3">
        {groups.map((g) => (
          <div key={g.title}>
            <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-sidebar-foreground/70">{g.title}</p>
            <ul className="space-y-0.5">
              {g.items.map((n) => (
                <li key={n.to}>
                  <NavLink
                    to={n.to}
                    end={n.end}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        'flex min-h-11 items-center gap-3 rounded-md px-3 text-sm transition-colors lg:min-h-9',
                        focusRing,
                        isActive ? 'bg-sidebar-foreground/15 font-semibold' : 'text-sidebar-foreground/85 hover:bg-sidebar-foreground/10 hover:text-sidebar-foreground',
                      )
                    }
                  >
                    <n.icon aria-hidden className="size-5 shrink-0" strokeWidth={1.75} />
                    <span className="min-w-0 flex-1 truncate">{n.label}</span>
                    {!!n.count && (
                      <span className="rounded-full bg-sidebar-foreground px-2 text-xs font-semibold leading-5 text-sidebar" aria-label={`${n.count} ${n.countLabel}`}>
                        {n.count > 99 ? '99+' : n.count}
                      </span>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-sidebar-foreground/15 px-3 py-2">
        {/* En la computadora el nombre va en el encabezado; en el panel del celular, aquí. */}
        {onNavigate && (
          <>
            <p className="truncate px-3 pt-1 text-sm font-semibold">
              {session.user.firstName} {session.user.lastName}
            </p>
            <p className="truncate px-3 pb-2 text-xs text-sidebar-foreground/75">{session.membership?.roleName}</p>
          </>
        )}
        <div className="flex gap-1">
          <NavLink
            to="/app/cuenta"
            onClick={onNavigate}
            className={({ isActive }) =>
              cn('flex min-h-11 flex-1 items-center gap-2 rounded-md px-3 text-sm hover:bg-sidebar-foreground/10 lg:min-h-10', focusRing, isActive && 'bg-sidebar-foreground/15 font-semibold')
            }
          >
            <CircleUser aria-hidden className="size-5" strokeWidth={1.75} />
            Mi cuenta
          </NavLink>
          <SidebarLogout className={focusRing} />
        </div>
      </div>
    </div>
  );
}

function SidebarLogout({ className }: { className: string }) {
  const logout = useLogout();
  const navigate = useNavigate();
  return (
    <button
      type="button"
      disabled={logout.isPending}
      onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/ingresar', { replace: true }) })}
      className={cn('flex min-h-11 items-center gap-2 rounded-md px-3 text-sm hover:bg-sidebar-foreground/10 disabled:opacity-60 lg:min-h-10', className)}
    >
      <LogOut aria-hidden className="size-5" strokeWidth={1.75} />
      Salir
    </button>
  );
}

/** En el celular el menú se abre como un panel sobre la pantalla. */
function MobileMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menú">
      <div className="absolute inset-0 bg-foreground/50" onClick={onClose} aria-hidden />
      <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-xl">
        <Sidebar onNavigate={onClose} />
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Cerrar el menú"
          className="absolute right-2 top-4 inline-flex size-11 items-center justify-center rounded-md text-sidebar-foreground hover:bg-sidebar-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-foreground"
        >
          <X aria-hidden className="size-5" />
        </button>
      </div>
    </div>
  );
}

/** Dónde está la persona: grupo y sección del menú, para que el encabezado de la computadora no quede vacío. */
function PageCrumb() {
  const { pathname } = useLocation();
  const groups = useNavGroups();
  const extra: Array<{ to: string; label: string; group: string }> = [
    { to: '/app/cuenta', label: 'Mi cuenta', group: 'Tu cuenta' },
    { to: '/app/avisos', label: 'Avisos', group: 'Tu cuenta' },
  ];
  const all = [...groups.flatMap((g) => g.items.map((i) => ({ to: i.to, label: i.label, group: g.title }))), ...extra];
  const match = all
    .filter((i) => (i.to === '/app' ? pathname === '/app' || pathname === '/app/' : pathname === i.to || pathname.startsWith(`${i.to}/`)))
    .sort((a, b) => b.to.length - a.to.length)[0];
  return (
    <div className="hidden min-w-0 flex-1 items-center gap-2 text-sm lg:flex">
      {match && (
        <>
          <span className="truncate text-muted-foreground">{match.group}</span>
          <span aria-hidden className="text-muted-foreground">›</span>
          <Link to={match.to} className="truncate font-display font-bold hover:underline">
            {match.label}
          </Link>
        </>
      )}
    </div>
  );
}

const todayFmt = new Intl.DateTimeFormat('es-CR', { weekday: 'long', day: 'numeric', month: 'long' });

function TodayLabel() {
  const text = todayFmt.format(new Date());
  return <p className="hidden px-2 text-sm text-muted-foreground first-letter:uppercase xl:block">{text}</p>;
}

/** Nombre y rol de quien usa el panel, con acceso a «Mi cuenta». */
function UserChip() {
  const session = useCurrentSession();
  const name = `${session.user.firstName} ${session.user.lastName}`.trim();
  return (
    <NavLink
      to="/app/cuenta"
      aria-label={`Mi cuenta: ${name}`}
      className={({ isActive }) =>
        cn(
          'ml-1 flex min-h-11 items-center gap-2 rounded-full p-1 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-10 lg:pr-3',
          isActive && 'bg-muted',
        )
      }
    >
      <Initials name={name} className="size-9 text-sm" />
      <span className="hidden min-w-0 max-w-44 text-left leading-tight lg:block">
        <span className="block truncate text-sm font-semibold">{name}</span>
        {session.membership?.roleName && <span className="block truncate text-xs text-muted-foreground">{session.membership.roleName}</span>}
      </span>
    </NavLink>
  );
}

function FullShell() {
  const session = useCurrentSession();
  const org = useOrganization();
  const can = useCan();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const daysLeft = session.organization.status === 'trial' ? trialDaysLeft(session.organization.trialEndsAt) : null;
  const pastDue = session.organization.status === 'past_due';

  return (
    <div className="min-h-dvh lg:pl-64">
      <aside className="fixed inset-y-0 left-0 hidden w-64 lg:block">
        <Sidebar />
      </aside>
      <MobileMenu open={menuOpen} onClose={closeMenu} />
      {daysLeft !== null && (
        <div className="bg-accent px-4 py-2 text-center text-sm text-accent-foreground">
          {daysLeft === 1 ? 'Te queda 1 día de prueba gratis.' : `Te quedan ${daysLeft} días de prueba gratis.`}
          {can('billing.manage') && (
            <Link to={PLAN_URL} className="ml-2 font-medium underline">
              Elegir un plan
            </Link>
          )}
        </div>
      )}
      {pastDue && (
        <div className="bg-destructive/10 px-4 py-2 text-center text-sm text-destructive">
          Hay una mensualidad vencida. Si no se paga, el acceso se detiene.
          {can('billing.manage') && (
            <Link to={PLAN_URL} className="ml-2 font-medium underline">
              Ver la factura
            </Link>
          )}
        </div>
      )}
      <header className="sticky top-0 z-40 border-b bg-card/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 lg:px-8">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Abrir el menú"
            aria-expanded={menuOpen}
            className="-ml-2 inline-flex size-11 items-center justify-center rounded-md hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
          >
            <Menu aria-hidden className="size-6" />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-2 lg:hidden">
            <OrganizationLogo className="size-8" />
            <p className="truncate font-display font-bold">{org.branding.displayName ?? org.name}</p>
          </div>
          <PageCrumb />
          <TodayLabel />
          <ProfileSwitcher />
          <NotificationBell to="/app/avisos" />
          <UserChip />
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 lg:px-8">
        <Outlet />
      </main>
    </div>
  );
}
