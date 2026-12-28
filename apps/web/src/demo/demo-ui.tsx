import type { QueryClient } from '@tanstack/react-query';
import { ArrowRight, Dumbbell, Globe, Salad, Sprout, Store, UserRound, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/cn';
import { type DemoRole, demoRole, setDemoRole } from './mock';

type Navigate = (to: string) => void;
const hooks: { navigate?: Navigate; queryClient?: QueryClient; known?: (path: string) => boolean } = {};

/** main.tsx entrega el enrutador y la caché para cambiar de vista. */
export function connectDemo(navigate: Navigate, queryClient: QueryClient, known: (path: string) => boolean) {
  hooks.navigate = navigate;
  hooks.queryClient = queryClient;
  hooks.known = known;
  (window as { snDemoGo?: Navigate }).snDemoGo = navigate;
  // Enlaces que abrirían otra pestaña o recargarían: se abren aquí mismo.
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0) return;
    const a = (e.target as Element | null)?.closest?.('a');
    if (!a) return;
    const href = a.getAttribute('href');
    if (!href || !href.startsWith('/')) return;
    e.preventDefault();
    if (href.startsWith('/api/')) return;
    hooks.navigate?.(href);
  });
  window.addEventListener('sn-demo-logout', () => {
    setTimeout(() => {
      hooks.queryClient?.clear();
      hooks.navigate?.('/demo');
    }, 0);
  });
}

const VIEWS: { role: DemoRole | 'site'; short: string; name: string; who: string; text: string; icon: typeof Store; tone: string }[] = [
  { role: 'owner', short: 'Dueña', name: 'Dueña de la clínica', who: 'Ana Duarte', text: 'Todo el sistema: clientes, agenda del equipo, reportes, equipo, sitio público y configuración.', icon: Store, tone: 'bg-secondary text-primary' },
  { role: 'nutritionist', short: 'Nutricionista', name: 'Nutricionista', who: 'Laura Mora', text: 'Sus clientes, expediente, mediciones, planes de alimentación, cuestionarios y chat.', icon: Salad, tone: 'bg-warning-soft text-warning-soft-foreground' },
  { role: 'trainer', short: 'Entrenador', name: 'Entrenador', who: 'Diego Vargas', text: 'Rutinas con ejercicios y videos, registro de entrenamientos, citas y avance.', icon: Dumbbell, tone: 'bg-info-soft text-info-soft-foreground' },
  { role: 'client', short: 'Cliente', name: 'Cliente (app del paciente)', who: 'Carlos Rojas', text: 'Su plan del día, rutina, cuestionario, avance, pedir cita, chat y fotos.', icon: UserRound, tone: 'bg-violet-soft text-violet-soft-foreground' },
  { role: 'site', short: 'Sitio público', name: 'Sitio público de la clínica', who: 'Lo que ven los interesados', text: 'Página de la clínica con servicios y formulario de contacto.', icon: Globe, tone: 'bg-accent-soft text-accent-soft-foreground' },
];

function enter(next: DemoRole | 'site') {
  hooks.queryClient?.clear();
  if (next === 'site') {
    setDemoRole(null);
    hooks.navigate?.('/');
    return;
  }
  setDemoRole(next);
  hooks.navigate?.(next === 'client' ? '/portal' : '/app');
}

/** Pantalla de entrada de la demo: elegir con qué vista recorrer el sistema. */
export function DemoPicker() {
  return (
    <main className="min-h-dvh bg-background px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2rem,env(safe-area-inset-top))]">
      <div className="mx-auto max-w-3xl">
        <div className="flex items-center gap-3">
          <span className="grid size-12 place-items-center rounded-2xl bg-primary text-primary-foreground">
            <Sprout className="size-6" aria-hidden />
          </span>
          <div>
            <p className="text-sm font-medium text-primary">Demostración</p>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Sistema Nutricional</h1>
          </div>
        </div>
        <p className="mt-4 max-w-2xl text-base text-muted-foreground">
          La plataforma para nutricionistas, entrenadores y sus clientes. Elegí una vista para recorrerla como la usa cada persona en la Clínica Brote Nutrición.
        </p>
        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
          {VIEWS.map((v, i) => (
            <li key={v.role} className="animate-in" style={{ animationDelay: `${i * 50}ms` }}>
              <button
                type="button"
                onClick={() => enter(v.role)}
                className="group flex h-full w-full items-start gap-3 rounded-2xl border bg-card p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-primary hover:shadow-md focus-visible:outline-2 focus-visible:outline-primary"
              >
                <span className={cn('grid size-11 shrink-0 place-items-center rounded-xl', v.tone)}>
                  <v.icon className="size-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{v.name}</span>
                  <span className="block text-sm text-primary">{v.who}</span>
                  <span className="mt-1 block text-sm text-muted-foreground">{v.text}</span>
                </span>
                <ArrowRight className="mt-1 size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-sm text-muted-foreground">Datos de muestra. Podés tocar, abrir formularios y guardar: nada queda guardado.</p>
      </div>
    </main>
  );
}

/** Botón flotante para volver a elegir la vista. */
export function DemoBar() {
  const [path, setPath] = useState('');
  useEffect(() => {
    const id = setInterval(() => setPath(document.body.dataset.demoPath ?? ''), 400);
    return () => clearInterval(id);
  }, []);
  if (path === '/demo') return null;
  const who = VIEWS.find((v) => v.role === (demoRole() ?? 'site'));
  return (
    <button
      type="button"
      onClick={() => {
        hooks.navigate?.('/demo');
      }}
      aria-label="Cambiar de vista en la demostración"
      className={cn(
        'fixed right-3 z-50 flex items-center gap-1.5 rounded-full border bg-card/95 px-3 py-2 text-xs font-medium shadow-lg backdrop-blur',
        path.startsWith('/portal') ? 'bottom-[calc(env(safe-area-inset-bottom)+5.25rem)]' : 'bottom-[calc(env(safe-area-inset-bottom)+0.75rem)]',
      )}
    >
      <Users className="size-3.5 text-primary" aria-hidden />
      <span>{who ? who.short : 'Cambiar vista'}</span>
    </button>
  );
}
