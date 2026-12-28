import {
  Apple,
  BadgeCheck,
  BellRing,
  CalendarDays,
  Camera,
  ChartLine,
  Check,
  ChevronDown,
  Circle,
  ClipboardCheck,
  ClipboardList,
  Dumbbell,
  FileText,
  House,
  ListChecks,
  Lock,
  type LucideIcon,
  MessageCircle,
  MessagesSquare,
  NotebookPen,
  Pill,
  Ruler,
  Salad,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  TrendingUp,
  X,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';

/**
 * Secciones de la ficha del cliente agrupadas por categoría (D150). En la
 * computadora, una barra con «Resumen» y un botón por categoría que despliega
 * sus secciones; en el celular, un botón con la sección actual que abre una hoja
 * desde abajo con todas las categorías. Las secciones y sus permisos los decide
 * la ficha: aquí solo se acomodan. Una sección que no esté en ningún grupo cae
 * en el último, para que nunca se pierda.
 */
export type ClientSection = { key: string; label: string };

type Group = { key: string; label: string; icon: LucideIcon; sections: string[] };

const GROUPS: Group[] = [
  { key: 'salud', label: 'Salud', icon: Stethoscope, sections: ['expediente', 'consultas', 'mediciones'] },
  { key: 'plan', label: 'Plan y rutina', icon: Salad, sections: ['plan', 'medicamentos', 'entrenamiento', 'recordatorios'] },
  { key: 'seguimiento', label: 'Seguimiento', icon: TrendingUp, sections: ['cumplimiento', 'cuestionario', 'avance', 'fotos', 'ia'] },
  { key: 'contacto', label: 'Contacto', icon: MessagesSquare, sections: ['citas', 'mensajes'] },
  { key: 'archivo', label: 'Documentos', icon: ShieldCheck, sections: ['documentos', 'consentimientos', 'privacidad'] },
];

const LOOK: Record<string, { icon: LucideIcon; hint: string }> = {
  resumen: { icon: House, hint: 'Datos, equipo de atención y portal' },
  expediente: { icon: ClipboardList, hint: 'Objetivos, hábitos y antecedentes' },
  consultas: { icon: NotebookPen, hint: 'Notas de cada consulta' },
  mediciones: { icon: Ruler, hint: 'Peso, pliegues e indicadores' },
  plan: { icon: Apple, hint: 'Plan alimenticio y sus versiones' },
  medicamentos: { icon: Pill, hint: 'Lo que toma y sus suplementos' },
  entrenamiento: { icon: Dumbbell, hint: 'Rutinas y lo que ha entrenado' },
  recordatorios: { icon: BellRing, hint: 'Avisos del plan, la rutina y el agua' },
  cumplimiento: { icon: ListChecks, hint: 'Lo que marca cada día' },
  cuestionario: { icon: ClipboardCheck, hint: 'Respuestas de cada semana' },
  avance: { icon: ChartLine, hint: 'Reporte de avance para imprimir' },
  fotos: { icon: Camera, hint: 'Fotos de progreso por fecha' },
  ia: { icon: Sparkles, hint: 'Resumen de avance en borrador' },
  citas: { icon: CalendarDays, hint: 'Próximas citas y anteriores' },
  mensajes: { icon: MessageCircle, hint: 'Chat con el cliente' },
  documentos: { icon: FileText, hint: 'Exámenes y otros archivos' },
  consentimientos: { icon: BadgeCheck, hint: 'Lo que autorizó y cuándo' },
  privacidad: { icon: Lock, hint: 'Exportar sus datos y solicitudes' },
};

const look = (key: string) => LOOK[key] ?? { icon: Circle, hint: '' };

type Built = Group & { items: ClientSection[] };

/** Arma los grupos con las secciones que hay, en el orden de cada grupo. */
export function groupSections(sections: ClientSection[]): { summary?: ClientSection; groups: Built[] } {
  const byKey = new Map(sections.map((s) => [s.key, s]));
  const placed = new Set<string>(['resumen']);
  const groups: Built[] = GROUPS.map((g) => {
    const items = g.sections.flatMap((k) => {
      const s = byKey.get(k);
      if (!s) return [];
      placed.add(k);
      return [s];
    });
    return { ...g, items };
  });
  const rest = sections.filter((s) => !placed.has(s.key));
  if (rest.length) groups[groups.length - 1]!.items.push(...rest);
  return { summary: byKey.get('resumen'), groups: groups.filter((g) => g.items.length > 0) };
}

type Props = {
  id?: string;
  sections: ClientSection[];
  current: string;
  /** Sección del paso que sigue en el arranque: lleva un punto que late. */
  next?: string | null;
  onSelect: (key: string) => void;
  /** Título de la hoja del celular. */
  title: string;
};

export function ClientSectionsNav({ id, sections, current, next, onSelect, title }: Props) {
  const { summary, groups } = groupSections(sections);
  const currentGroup = groups.find((g) => g.items.some((i) => i.key === current));
  const currentSection = sections.find((s) => s.key === current) ?? summary;
  return (
    <nav id={id} className="@container scroll-mt-24" aria-label="Secciones del expediente">
      <DesktopBar summary={summary} groups={groups} current={current} currentGroup={currentGroup?.key} next={next} onSelect={onSelect} />
      <MobileSwitcher
        summary={summary}
        groups={groups}
        current={current}
        currentGroup={currentGroup}
        currentSection={currentSection}
        next={next}
        onSelect={onSelect}
        title={title}
      />
    </nav>
  );
}

function NextDot({ className }: { className?: string }) {
  return (
    <span className={cn('relative inline-flex size-2 shrink-0', className)} title="Paso que sigue">
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary/60" />
      <span className="relative inline-flex size-2 rounded-full bg-primary" />
    </span>
  );
}

const barButton = (active: boolean) =>
  cn(
    'relative inline-flex min-h-10 flex-auto items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 text-sm @4xl:gap-2 @4xl:px-3 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    active ? 'bg-secondary text-secondary-foreground ring-1 ring-primary/30' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
  );

function DesktopBar({
  summary,
  groups,
  current,
  currentGroup,
  next,
  onSelect,
}: {
  summary?: ClientSection;
  groups: Built[];
  current: string;
  currentGroup?: string;
  next?: string | null;
  onSelect: (key: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!bar.current?.contains(e.target as Node)) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(null);
      document.getElementById(`grupo-${open}`)?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (key: string) => {
    setOpen(null);
    onSelect(key);
  };

  return (
    <div ref={bar} className="hidden flex-wrap items-center gap-0.5 rounded-xl border bg-card p-1 @4xl:gap-1 @4xl:p-1.5 shadow-[0_1px_2px_rgb(16_24_40/0.04)] md:flex">
      {summary && (
        <button type="button" aria-current={current === 'resumen' ? 'page' : undefined} onClick={() => pick('resumen')} className={barButton(current === 'resumen')}>
          <House aria-hidden className="hidden size-4 @4xl:block" />
          {summary.label}
        </button>
      )}
      {groups.map((g) => {
        const active = currentGroup === g.key;
        const hasNext = !!next && next !== current && g.items.some((i) => i.key === next);
        const activeItem = active ? g.items.find((i) => i.key === current) : undefined;
        const Icon = g.icon;
        if (g.items.length === 1) {
          const only = g.items[0]!;
          return (
            <button
              key={g.key}
              type="button"
              aria-current={current === only.key ? 'page' : undefined}
              onClick={() => pick(only.key)}
              className={barButton(active)}
            >
              <Icon aria-hidden className="hidden size-4 @4xl:block" />
              {only.label}
              {hasNext && <NextDot />}
            </button>
          );
        }
        return (
          <div key={g.key} className="relative flex flex-auto">
            <button
              id={`grupo-${g.key}`}
              type="button"
              aria-expanded={open === g.key}
              aria-controls={`menu-${g.key}`}
              onClick={() => setOpen(open === g.key ? null : g.key)}
              className={cn(barButton(active), 'w-full', open === g.key && !active && 'bg-muted text-foreground')}
            >
              <Icon aria-hidden className="hidden size-4 @4xl:block" />
              <span>{g.label}</span>
              {activeItem && (
                <span className="sr-only rounded-md bg-card px-1.5 py-0.5 text-xs font-semibold text-primary ring-1 ring-primary/20 @5xl:not-sr-only">{activeItem.label}</span>
              )}
              {hasNext && <NextDot />}
              <ChevronDown aria-hidden className={cn('size-4 opacity-70 transition-transform duration-200', open === g.key && 'rotate-180')} />
            </button>
            {open === g.key && <GroupMenu group={g} current={current} next={next} onPick={pick} />}
          </div>
        );
      })}
    </div>
  );
}

function GroupMenu({ group, current, next, onPick }: { group: Built; current: string; next?: string | null; onPick: (key: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [alignRight, setAlignRight] = useState(false);
  // Si el menú se sale por la derecha, se abre hacia la izquierda.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const parent = el.parentElement?.getBoundingClientRect();
    if (parent && parent.left + el.offsetWidth > window.innerWidth - 16) setAlignRight(true);
  }, []);
  const Icon = group.icon;
  return (
    <div
      ref={ref}
      id={`menu-${group.key}`}
      className={cn(
        'animate-pop absolute top-full z-30 mt-2 w-80 rounded-xl border bg-card p-2 shadow-[0_12px_32px_rgb(16_24_40/0.14)]',
        alignRight ? 'right-0 origin-top-right' : 'left-0 origin-top-left',
      )}
    >
      <div className="flex items-center gap-2 px-2 pb-2 pt-1">
        <span className="grid size-7 place-items-center rounded-lg bg-secondary text-primary">
          <Icon aria-hidden className="size-4" />
        </span>
        <p className="text-sm font-bold">{group.label}</p>
        <span className="ml-auto text-xs text-muted-foreground">
          {group.items.length} {group.items.length === 1 ? 'sección' : 'secciones'}
        </span>
      </div>
      <ul className="space-y-0.5">
        {group.items.map((item, n) => {
          const { icon: ItemIcon, hint } = look(item.key);
          const selected = item.key === current;
          return (
            <li key={item.key} className="animate-enter" style={{ animationDelay: `${n * 30}ms` }}>
              <button
                type="button"
                aria-current={selected ? 'page' : undefined}
                onClick={() => onPick(item.key)}
                className={cn(
                  'flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  selected ? 'bg-secondary' : 'hover:bg-muted',
                )}
              >
                <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg', selected ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>
                  <ItemIcon aria-hidden className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn('block text-sm font-semibold', selected && 'text-secondary-foreground')}>{item.label}</span>
                  {hint && <span className="block truncate text-xs text-muted-foreground">{hint}</span>}
                </span>
                {item.key === next && !selected && <NextDot />}
                {selected && <Check aria-hidden className="size-4 text-primary" />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function MobileSwitcher({
  summary,
  groups,
  current,
  currentGroup,
  currentSection,
  next,
  onSelect,
  title,
}: {
  summary?: ClientSection;
  groups: Built[];
  current: string;
  currentGroup?: Built;
  currentSection?: ClientSection;
  next?: string | null;
  onSelect: (key: string) => void;
  title: string;
}) {
  const [open, setOpen] = useState(false);
  const CurrentIcon = look(currentSection?.key ?? 'resumen').icon;
  const hasNext = !!next && next !== current;
  return (
    <div className="md:hidden">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-left shadow-[0_1px_2px_rgb(16_24_40/0.04)] transition-colors active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
          <CurrentIcon aria-hidden className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-muted-foreground">{currentGroup?.label ?? 'Ficha del cliente'}</span>
          <span className="block truncate font-semibold">{currentSection?.label}</span>
        </span>
        {hasNext && <NextDot />}
        <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-3 py-1.5 text-sm font-semibold text-secondary-foreground">
          Secciones
          <ChevronDown aria-hidden className="size-4" />
        </span>
      </button>
      {open && (
        <SectionsSheet
          title={title}
          summary={summary}
          groups={groups}
          current={current}
          next={next}
          onClose={() => setOpen(false)}
          onPick={(key) => {
            setOpen(false);
            onSelect(key);
          }}
        />
      )}
    </div>
  );
}

function SectionsSheet({
  title,
  summary,
  groups,
  current,
  next,
  onClose,
  onPick,
}: {
  title: string;
  summary?: ClientSection;
  groups: Built[];
  current: string;
  next?: string | null;
  onClose: () => void;
  onPick: (key: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  const tile = (item: ClientSection, n: number) => {
    const { icon: Icon } = look(item.key);
    const selected = item.key === current;
    return (
      <button
        key={item.key}
        type="button"
        aria-current={selected ? 'page' : undefined}
        onClick={() => onPick(item.key)}
        style={{ animationDelay: `${n * 25}ms` }}
        className={cn(
          'animate-enter relative flex min-h-14 items-center gap-2.5 rounded-xl border p-2.5 text-left text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          selected ? 'border-primary/40 bg-secondary text-secondary-foreground' : 'bg-card active:bg-muted',
        )}
      >
        <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg', selected ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>
          <Icon aria-hidden className="size-4" />
        </span>
        <span className="min-w-0 flex-1 leading-tight">{item.label}</span>
        {item.key === next && !selected && <NextDot className="absolute right-2 top-2" />}
      </button>
    );
  };
  let n = 0;
  return (
    <dialog
      ref={ref}
      aria-labelledby="secciones-titulo"
      className="sheet-dialog m-0 h-full max-h-none w-full max-w-none overflow-hidden bg-transparent p-0"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div
        className="flex h-full w-full items-end"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="sheet-panel max-h-[85vh] w-full overflow-y-auto rounded-t-2xl bg-card px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 shadow-xl">
          <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-border" aria-hidden />
          <div className="mb-3 flex items-center gap-2">
            <h2 id="secciones-titulo" className="flex-1 text-lg font-bold">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X aria-hidden className="size-5" />
            </button>
          </div>
          {summary && <div className="mb-4 grid">{tile(summary, n++)}</div>}
          <div className="space-y-4">
            {groups.map((g) => {
              const Icon = g.icon;
              return (
                <section key={g.key} aria-label={g.label}>
                  <h3 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                    <Icon aria-hidden className="size-3.5 text-primary" />
                    {g.label}
                  </h3>
                  <div className="grid grid-cols-2 gap-2">{g.items.map((i) => tile(i, n++))}</div>
                </section>
              );
            })}
          </div>
        </div>
      </div>
    </dialog>
  );
}
