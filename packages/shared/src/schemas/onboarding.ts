import type { ClientSummary } from './clients';

/**
 * Arranque del cliente (D144): los pasos para dejar a un cliente nuevo con su
 * plan en marcha, en orden. No tienen tabla propia: el estado de cada paso sale
 * de lo que ya guardan los otros módulos (consentimientos, expediente,
 * consultas, mediciones, plan, rutina, portal, cuestionario y citas).
 */

export const ONBOARDING_STEP_KEYS = [
  'consent',
  'intake',
  'consultation',
  'measurements',
  'mealPlan',
  'routine',
  'portal',
  'questionnaire',
  'appointment',
] as const;
export type OnboardingStepKey = (typeof ONBOARDING_STEP_KEYS)[number];

/** Pendiente, a medio camino o listo. */
export type OnboardingState = 'todo' | 'doing' | 'done';

export const ONBOARDING_STEPS: Record<
  OnboardingStepKey,
  {
    title: string;
    /** Qué se hace en el paso, en una línea. */
    about: string;
    /** Los opcionales no cuentan para dar el arranque por terminado. */
    optional: boolean;
    /** Pestaña de la ficha donde se hace (`seccion`). */
    section: string;
    /** Texto del botón que lleva al paso. */
    action: string;
  }
> = {
  consent: {
    title: 'Consentimientos',
    about: 'Que autorice guardar sus datos personales y de salud.',
    optional: false,
    section: 'consentimientos',
    action: 'Registrar consentimiento',
  },
  intake: {
    title: 'Objetivos y hábitos',
    about: 'Qué quiere lograr, cuánto se mueve y cómo come.',
    optional: false,
    section: 'expediente',
    action: 'Llenar expediente',
  },
  consultation: {
    title: 'Primera consulta',
    about: 'Motivo, evaluación y lo que acordaron.',
    optional: false,
    section: 'consultas',
    action: 'Anotar consulta',
  },
  measurements: {
    title: 'Mediciones iniciales',
    about: 'Peso, talla y las medidas que vas a seguir.',
    optional: false,
    section: 'mediciones',
    action: 'Tomar medidas',
  },
  mealPlan: {
    title: 'Plan alimenticio',
    about: 'Armarlo y publicarlo para que lo vea y lo marque.',
    optional: false,
    section: 'plan',
    action: 'Armar plan',
  },
  routine: {
    title: 'Rutina de entrenamiento',
    about: 'Si también entrena con ustedes.',
    optional: true,
    section: 'entrenamiento',
    action: 'Armar rutina',
  },
  portal: {
    title: 'Acceso al portal',
    about: 'Para que vea su plan y marque lo que cumple cada día.',
    optional: false,
    section: 'resumen',
    action: 'Enviar invitación',
  },
  questionnaire: {
    title: 'Cuestionario semanal',
    about: 'Cómo le fue en la semana, sin esperar a la cita.',
    optional: true,
    section: 'cuestionario',
    action: 'Programar cuestionario',
  },
  appointment: {
    title: 'Próxima cita',
    about: 'Dejar agendado el seguimiento.',
    optional: false,
    section: 'citas',
    action: 'Agendar cita',
  },
};

/**
 * Lo que se sabe de un cliente para su arranque. Un dato en `undefined` es un
 * paso que quien consulta no tiene permiso de ver: no se muestra ni cuenta.
 */
export type OnboardingFacts = {
  /** Consentimientos del expediente vigentes, de los que se piden. */
  consents?: { granted: number; required: number };
  /** Objetivos y nivel de actividad del expediente. */
  intake?: { hasGoals: boolean; hasActivity: boolean; started: boolean };
  consultations?: { count: number; lastAt: string | null };
  measurements?: { count: number; lastAt: string | null };
  mealPlan?: 'none' | 'draft' | 'active';
  routine?: 'none' | 'draft' | 'active';
  portal: { access: boolean; hasEmail: boolean };
  questionnaire?: { active: boolean };
  /** La próxima cita que no está cancelada. */
  appointment?: { startsAt: string; status: 'requested' | 'confirmed' } | null;
};

export type OnboardingStep = {
  key: OnboardingStepKey;
  state: OnboardingState;
  optional: boolean;
  /** Un dato corto para la tarjeta (cuántas, cuándo o qué falta). */
  note: string | null;
  /** Fecha y hora que la pantalla muestra en la tarjeta (ISO), si aplica. */
  at: string | null;
};

export type ClientOnboarding = {
  steps: OnboardingStep[];
  /** Pasos obligatorios listos y en total. */
  done: number;
  total: number;
  /** El primer paso obligatorio sin terminar; si no queda ninguno, el primer opcional. */
  next: OnboardingStepKey | null;
  /** Todos los obligatorios listos: el plan está en marcha. */
  complete: boolean;
};

export type ClientOnboardingRow = { client: ClientSummary; onboarding: ClientOnboarding };

function plural(n: number, one: string, many: string): string {
  return n === 1 ? `1 ${one}` : `${n} ${many}`;
}

/** Arma los pasos y su estado. Función pura: la usan la API y las pruebas. */
export function buildOnboarding(f: OnboardingFacts): ClientOnboarding {
  const steps: OnboardingStep[] = [];
  const add = (key: OnboardingStepKey, state: OnboardingState, note: string | null = null, at: string | null = null) =>
    steps.push({ key, state, optional: ONBOARDING_STEPS[key].optional, note, at });

  if (f.consents) {
    const { granted, required } = f.consents;
    if (granted >= required) add('consent', 'done', 'Datos personales y de salud autorizados');
    else if (granted > 0) add('consent', 'doing', `Falta ${plural(required - granted, 'autorización', 'autorizaciones')}`);
    else add('consent', 'todo');
  }
  if (f.intake) {
    const { hasGoals, hasActivity, started } = f.intake;
    if (hasGoals && hasActivity) add('intake', 'done', 'Objetivos y actividad anotados');
    else if (hasGoals || hasActivity || started) add('intake', 'doing', hasGoals ? 'Falta el nivel de actividad' : 'Faltan los objetivos');
    else add('intake', 'todo');
  }
  if (f.consultations) {
    const { count, lastAt } = f.consultations;
    if (count > 0) add('consultation', 'done', plural(count, 'consulta', 'consultas'), lastAt);
    else add('consultation', 'todo');
  }
  if (f.measurements) {
    const { count, lastAt } = f.measurements;
    if (count > 0) add('measurements', 'done', plural(count, 'toma de medidas', 'tomas de medidas'), lastAt);
    else add('measurements', 'todo');
  }
  if (f.mealPlan) {
    if (f.mealPlan === 'active') add('mealPlan', 'done', 'Plan vigente publicado');
    else if (f.mealPlan === 'draft') add('mealPlan', 'doing', 'Hay un borrador sin publicar');
    else add('mealPlan', 'todo');
  }
  if (f.routine) {
    if (f.routine === 'active') add('routine', 'done', 'Rutina vigente publicada');
    else if (f.routine === 'draft') add('routine', 'doing', 'Hay un borrador sin publicar');
    else add('routine', 'todo');
  }
  if (f.portal.access) add('portal', 'done', 'Ya entra a su portal');
  else add('portal', 'todo', f.portal.hasEmail ? null : 'Primero agregale un correo');
  if (f.questionnaire) {
    if (f.questionnaire.active) add('questionnaire', 'done', 'Programado cada semana');
    else add('questionnaire', 'todo');
  }
  if (f.appointment !== undefined) {
    const a = f.appointment;
    if (a?.status === 'confirmed') add('appointment', 'done', 'Confirmada', a.startsAt);
    else if (a) add('appointment', 'doing', 'Pedida, falta confirmarla', a.startsAt);
    else add('appointment', 'todo');
  }

  const required = steps.filter((s) => !s.optional);
  const done = required.filter((s) => s.state === 'done').length;
  const next = required.find((s) => s.state !== 'done')?.key ?? steps.find((s) => s.state !== 'done')?.key ?? null;
  return { steps, done, total: required.length, next, complete: done === required.length };
}
