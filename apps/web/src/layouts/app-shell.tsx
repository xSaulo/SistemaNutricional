import { trialDaysLeft } from '@sn/shared';
import {
  Activity,
  Apple,
  BookOpen,
  CalendarDays,
  ChartColumn,
  ClipboardCheck,
  ClipboardList,
  Dumbbell,
  House,
  Inbox,
  LogOut,
  type LucideIcon,
  Menu,
  MessageCircle,
  Search,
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
import { Input } from '@/components/ui/input';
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
      onClick={() =>
        logout.mutate(undefined, {
          onSettled: () => navigate('/ingresar', { replace: true }),
        })
      }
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
        <h1 className="text-3xl font-extrabold tracking-tight">Plan y pagos</h1>
        <BillingSettingsPage />
      </main>
    </div>
  );
}

type NavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  show: boolean;
  count?: number;
  countLabel?: string;
};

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
        {
          to: '/app/clientes',
          label: 'Clientes',
          icon: Users,
          show: can('clients.read'),
        },
        {
          to: '/app/mensajes',
          label: 'Mensajes',
          icon: MessageCircle,
          show: can('messages.manage'),
          count: unread.data,
          countLabel: 'sin leer',
        },
        {
          to: '/app/agenda',
          label: 'Agenda',
          icon: CalendarDays,
          show: can('appointments.manage'),
        },
        {
          to: '/app/interesados',
          label: 'Interesados',
          icon: Inbox,
          show: can('leads.manage'),
          count: newLeads.data,
          countLabel: 'nuevas',
        },
      ],
    },
    {
      title: 'Biblioteca',
      items: [
        {
          to: '/app/plantillas',
          label: 'Plantillas',
          icon: ClipboardList,
          show: can('nutrition.plans.read'),
        },
        {
          to: '/app/alimentos',
          label: 'Alimentos',
          icon: Apple,
          show: can('nutrition.plans.read'),
        },
        {
          to: '/app/rutinas',
          label: 'Rutinas',
          icon: Dumbbell,
          show: can('training.routines.read'),
        },
        {
          to: '/app/ejercicios',
          label: 'Ejercicios',
          icon: Activity,
          show: can('training.routines.read'),
        },
        {
          to: '/app/cuestionarios',
          label: 'Cuestionarios',
          icon: ClipboardCheck,
          show: can('questionnaires.read'),
        },
        { to: '/app/guias', label: 'Guías', icon: BookOpen, show: true },
      ],
    },
    {
      title: 'Clínica',
      items: [
        {
          to: '/app/reportes',
          label: 'Reportes',
          icon: ChartColumn,
          show: can('clients.read') && (can('measurements.read') || can('adherence.read') || can('questionnaires.read')),
        },
        {
          to: '/app/solicitudes',
          label: 'Solicitudes',
          icon: ShieldCheck,
          show: can('privacy.manage'),
          count: requests.data?.open,
          countLabel: 'abiertas',
        },
        {
          to: '/app/equipo',
          label: 'Equipo',
          icon: UserCog,
          show: can('members.read'),
        },
        {
          to: '/app/configuracion',
          label: 'Configuración',
          icon: Settings,
          show: can('organization.manage') || can('roles.manage') || can('billing.manage'),
        },
      ],
    },
  ];
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => i.show) })).filter((g) => g.items.length > 0);
}

/** Contenido del menú lateral (D138): tinta, lo activo en lima y contadores en coral. Es el mismo en la computadora y en el panel del celular. */
function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const session = useCurrentSession();
  const org = useOrganization();
  const groups = useNavGroups();
  const name = `${session.user.firstName} ${session.user.lastName}`.trim();
  const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex items-center gap-3 px-5 pb-2 pt-4">
        <OrganizationLogo className="size-10 rounded-xl" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-lg font-extrabold leading-tight">{org.branding.displayName ?? org.name}</p>
          <p className="truncate text-xs text-ink-subtle">Panel del equipo</p>
        </div>
      </div>
      <nav aria-label="Secciones" className="flex-1 space-y-2.5 overflow-y-auto px-3 pb-2 pt-1">
        {groups.map((g) => (
          <div key={g.title}>
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-subtle">{g.title}</p>
            <ul className="space-y-0.5">
              {g.items.map((n) => (
                <li key={n.to}>
                  <NavLink
                    to={n.to}
                    end={n.end}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        'group flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm transition-colors lg:min-h-9',
                        focusRing,
                        isActive ? 'bg-accent font-semibold text-accent-foreground' : 'text-ink-muted hover:bg-ink-2 hover:text-ink-foreground',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <n.icon aria-hidden className="size-[18px] shrink-0" strokeWidth={isActive ? 2.25 : 1.9} />
                        <span className="min-w-0 flex-1 truncate">{n.label}</span>
                        {!!n.count && (
                          <span
                            className={cn(
                              'min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold leading-5',
                              isActive ? 'bg-ink text-ink-foreground' : 'bg-attention text-attention-foreground',
                            )}
                            aria-label={`${n.count} ${n.countLabel}`}
                          >
                            {n.count > 99 ? '99+' : n.count}
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="px-3 pb-3">
        <div className="flex items-center gap-1 rounded-2xl bg-ink-2 p-1.5">
          <NavLink
            to="/app/cuenta"
            onClick={onNavigate}
            aria-label={`Mi cuenta: ${name}`}
            className={({ isActive }) => cn('flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl p-1.5 hover:bg-ink-3', focusRing, isActive && 'bg-ink-3')}
          >
            <Initials name={name} className="size-9 bg-accent text-sm text-accent-foreground" />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-sm font-semibold">{name}</span>
              <span className="block truncate text-xs text-ink-subtle">{session.membership?.roleName ?? 'Mi cuenta'}</span>
            </span>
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
      aria-label="Salir"
      title="Salir"
      onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/ingresar', { replace: true }) })}
      className={cn('inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-muted hover:bg-ink-3 hover:text-ink-foreground disabled:opacity-60', className)}
    >
      <LogOut aria-hidden className="size-[18px]" strokeWidth={1.9} />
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
      <div className="absolute inset-0 bg-ink/60 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-xl">
        <Sidebar onNavigate={onClose} />
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Cerrar el menú"
          className="absolute right-2 top-4 inline-flex size-11 items-center justify-center rounded-xl text-sidebar-foreground hover:bg-ink-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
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
          <span aria-hidden className="text-muted-foreground">
            ›
          </span>
          <Link to={match.to} className="truncate font-semibold text-foreground hover:underline">
            {match.label}
          </Link>
        </>
      )}
    </div>
  );
}

const todayFmt = new Intl.DateTimeFormat('es-CR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

function TodayLabel() {
  const text = todayFmt.format(new Date());
  return <p className="hidden px-2 text-sm text-muted-foreground first-letter:uppercase xl:block">{text}</p>;
}

/** Busca clientes desde cualquier pantalla: abre la lista con lo escrito. */
function ClientSearch() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [q, setQ] = useState('');
  // La lista de clientes ya tiene su propia búsqueda.
  if (pathname === '/app/clientes') return null;
  return (
    <form
      role="search"
      className="relative hidden w-full max-w-xs md:block"
      onSubmit={(e) => {
        e.preventDefault();
        navigate(q.trim() ? `/app/clientes?q=${encodeURIComponent(q.trim())}` : '/app/clientes');
        setQ('');
      }}
    >
      <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Buscar clientes"
        aria-label="Buscar clientes"
        className="h-10 rounded-full pl-10"
      />
    </form>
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
        <div className="bg-ink px-4 py-2 text-center text-sm text-ink-foreground">
          <span aria-hidden className="mr-2 inline-block size-2 rounded-full bg-accent align-middle" />
          {daysLeft === 1 ? 'Te queda 1 día de prueba gratis.' : `Te quedan ${daysLeft} días de prueba gratis.`}
          {can('billing.manage') && (
            <Link to={PLAN_URL} className="ml-2 font-semibold text-accent underline-offset-4 hover:underline">
              Elegir un plan
            </Link>
          )}
        </div>
      )}
      {pastDue && (
        <div className="bg-attention-soft px-4 py-2 text-center text-sm text-attention-soft-foreground">
          Hay una mensualidad vencida. Si no se paga, el acceso se detiene.
          {can('billing.manage') && (
            <Link to={PLAN_URL} className="ml-2 font-medium underline">
              Ver la factura
            </Link>
          )}
        </div>
      )}
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 lg:px-8">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Abrir el menú"
            aria-expanded={menuOpen}
            className="-ml-2 inline-flex size-11 items-center justify-center rounded-xl hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
          >
            <Menu aria-hidden className="size-6" />
          </button>
          <div className="flex min-w-0 flex-1 items-center gap-2 lg:hidden">
            <OrganizationLogo className="size-8" />
            <p className="truncate font-display font-bold">{org.branding.displayName ?? org.name}</p>
          </div>
          <PageCrumb />
          <ClientSearch />
          <TodayLabel />
          <ProfileSwitcher />
          <NotificationBell to="/app/avisos" />
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 lg:px-8 lg:py-8">
        <Outlet />
      </main>
    </div>
  );
}
