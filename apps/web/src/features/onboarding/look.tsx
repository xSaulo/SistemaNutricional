import type { OnboardingState, OnboardingStepKey } from '@sn/shared';
import { CalendarCheck, CircleCheck, CircleDashed, ClipboardList, Dumbbell, LoaderCircle, type LucideIcon, Ruler, Salad, ShieldCheck, Smartphone, Stethoscope, Target } from 'lucide-react';

/** Ícono y color de cada paso del arranque (D144). Colores del tema, nunca fijos. */
export const STEP_LOOK: Record<OnboardingStepKey, { icon: LucideIcon; tone: string }> = {
  consent: { icon: ShieldCheck, tone: 'bg-info-soft text-info-soft-foreground' },
  intake: { icon: Target, tone: 'bg-violet-soft text-violet-soft-foreground' },
  consultation: { icon: Stethoscope, tone: 'bg-secondary text-secondary-foreground' },
  measurements: { icon: Ruler, tone: 'bg-warning-soft text-warning-soft-foreground' },
  mealPlan: { icon: Salad, tone: 'bg-accent-soft text-accent-soft-foreground' },
  routine: { icon: Dumbbell, tone: 'bg-attention-soft text-attention-soft-foreground' },
  portal: { icon: Smartphone, tone: 'bg-info-soft text-info-soft-foreground' },
  questionnaire: { icon: ClipboardList, tone: 'bg-violet-soft text-violet-soft-foreground' },
  appointment: { icon: CalendarCheck, tone: 'bg-warning-soft text-warning-soft-foreground' },
};

export const STATE_LOOK: Record<OnboardingState, { label: string; icon: LucideIcon; dot: string; head: string }> = {
  todo: { label: 'Por hacer', icon: CircleDashed, dot: 'bg-input', head: 'text-muted-foreground' },
  doing: { label: 'En curso', icon: LoaderCircle, dot: 'bg-warning-soft-foreground', head: 'text-warning-soft-foreground' },
  done: { label: 'Listo', icon: CircleCheck, dot: 'bg-primary', head: 'text-primary' },
};

/** Barra de avance por tramos: un tramo por paso obligatorio, con su estado. */
export function StepTrack({ states, className = '' }: { states: OnboardingState[]; className?: string }) {
  return (
    <div className={`flex gap-1 ${className}`} aria-hidden>
      {states.map((s, i) => (
        <span
          key={i}
          className={`h-1.5 flex-1 rounded-full transition-colors duration-500 ${s === 'done' ? 'bg-primary' : s === 'doing' ? 'bg-warning-soft-foreground/60' : 'bg-muted-foreground/15'}`}
        />
      ))}
    </div>
  );
}
