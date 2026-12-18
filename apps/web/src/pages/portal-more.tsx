import { Bell, BookOpen, CalendarDays, Camera, ChevronRight, CircleUser, ClipboardCheck, LogOut, type LucideIcon, ShieldCheck } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { Card } from '@/components/ui/card';
import { useLogout } from '@/features/auth/session';
import { ProfileSwitcher } from '@/layouts/profile-switcher';

const LINKS: Array<{ to: string; label: string; hint: string; icon: LucideIcon }> = [
  { to: '/portal/cuestionario', label: 'Cuestionario', hint: 'Cómo te fue en la semana', icon: ClipboardCheck },
  { to: '/portal/citas', label: 'Citas', hint: 'Tus citas y pedir una nueva', icon: CalendarDays },
  { to: '/portal/fotos', label: 'Mis fotos', hint: 'Fotos de progreso', icon: Camera },
  { to: '/portal/guias', label: 'Guías', hint: 'Porciones, medidas y agua', icon: BookOpen },
  { to: '/portal/avisos', label: 'Avisos', hint: 'Recordatorios y avisos del equipo', icon: Bell },
  { to: '/portal/datos', label: 'Mis datos', hint: 'Descargar o pedir cambios', icon: ShieldCheck },
  { to: '/portal/cuenta', label: 'Mi cuenta', hint: 'Contraseña y seguridad', icon: CircleUser },
];

/** «Más» del portal: lo que no cabe en la barra de abajo. */
export function PortalMorePage() {
  const logout = useLogout();
  const navigate = useNavigate();
  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">Más</h1>
      <Card className="overflow-hidden">
        <ul className="divide-y">
          {LINKS.map((l) => (
            <li key={l.to}>
              <Link to={l.to} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
                  <l.icon aria-hidden className="size-5" strokeWidth={1.9} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{l.label}</span>
                  <span className="block text-sm text-muted-foreground">{l.hint}</span>
                </span>
                <ChevronRight aria-hidden className="size-5 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
      <ProfileSwitcher />
      <button
        type="button"
        disabled={logout.isPending}
        onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/ingresar', { replace: true }) })}
        className="flex min-h-11 items-center gap-2 rounded-md px-3 text-sm font-semibold text-destructive hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      >
        <LogOut aria-hidden className="size-5" />
        Salir
      </button>
    </div>
  );
}
