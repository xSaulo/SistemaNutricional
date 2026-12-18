import { daysBetween, type ProgressReport } from '@sn/shared';

/**
 * Datos mínimos para el resumen de avance (D125). Sale solo lo que hace falta
 * para leer la evolución: sin nombre, sin identificadores, sin contacto y sin
 * fechas de calendario (las fechas pasan a "día N del período"). La edad va en
 * años y el sexo solo para interpretar la composición corporal.
 */
export interface ProgressInput {
  user: string;
  sources: string[];
}

export const PROGRESS_SYSTEM_PROMPT = [
  'Sos un asistente que ayuda a nutricionistas y entrenadores a preparar la próxima consulta de una persona que atienden.',
  'Recibís datos de avance sin nombre: mediciones al inicio y al final del período, cumplimiento del plan por semana y respuestas numéricas del cuestionario semanal.',
  'Escribí un borrador breve en español de Costa Rica, dirigido al profesional (no a la persona atendida).',
  'Usá solo los datos recibidos. Si falta una parte o hay pocos datos, decilo en una línea; no inventes valores ni tendencias.',
  'No diagnostiqués, no recomendés medicamentos ni suplementos, y no propongás metas nuevas de calorías, peso o porcentajes: esas decisiones son del profesional.',
  'Si algo podría necesitar atención (por ejemplo, un cambio de peso muy rápido o un cumplimiento muy bajo varias semanas), sugerí revisarlo en consulta, sin alarmar.',
  'Formato: solo títulos que empiezan con "## ", viñetas que empiezan con "- " y párrafos cortos. Sin tablas, sin negritas.',
  'Usá estas secciones en este orden: ## Resumen, ## Lo que va bien, ## Lo que conviene revisar, ## Preguntas para la próxima consulta.',
  'Máximo 250 palabras.',
].join('\n');

function round(value: number | null, decimals = 1): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

function ageFrom(birthDate: string | null, today: string): number | null {
  if (!birthDate) return null;
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number];
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

export function buildProgressInput(
  report: ProgressReport,
  profile: { sex: 'female' | 'male' | null; birthDate: string | null },
): ProgressInput {
  const dayOf = (iso: string) => daysBetween(report.from, iso.slice(0, 10)) + 1;
  const sources: string[] = [];
  const data: Record<string, unknown> = {
    periodo_dias: daysBetween(report.from, report.to) + 1,
    sexo: profile.sex === 'female' ? 'mujer' : profile.sex === 'male' ? 'hombre' : 'sin dato',
    edad: ageFrom(profile.birthDate, report.today) ?? 'sin dato',
  };

  if (report.measurements) {
    const metrics = report.measurements.metrics
      .filter((m) => m.start || m.end)
      .map((m) => ({
        medida: m.name,
        unidad: m.unit,
        inicio: m.start ? { valor: round(m.start.value, m.decimals), dia: dayOf(m.start.measuredAt) } : null,
        final: m.end ? { valor: round(m.end.value, m.decimals), dia: dayOf(m.end.measuredAt) } : null,
        cambio: round(m.change, m.decimals),
      }));
    data.mediciones = { tomas_en_el_periodo: report.measurements.sessions, medidas: metrics };
    sources.push('measurements');
  }

  if (report.adherence) {
    data.cumplimiento = {
      promedio_pct: round(report.adherence.averagePct, 0),
      dias_contados: report.adherence.daysCounted,
      semanas: report.adherence.weeks.map((w, i) => ({
        semana: i + 1,
        promedio_pct: round(w.averagePct, 0),
        comidas: `${w.mealsDone}/${w.mealsPlanned}`,
        suplementos: `${w.supplementsDone}/${w.supplementsPlanned}`,
        entrenamientos: `${w.workoutsDone}/${w.workoutsPlanned}`,
        agua_ml: w.waterGoalMl ? `${w.waterMl}/${w.waterGoalMl}` : null,
      })),
    };
    sources.push('adherence');
  }

  if (report.questionnaire) {
    data.cuestionario = {
      semanas_contestadas: `${report.questionnaire.submitted}/${report.questionnaire.total}`,
      preguntas: report.questionnaire.questions.map((q) => ({
        pregunta: q.prompt,
        escala: q.scaleMin !== null && q.scaleMax !== null ? `${q.scaleMin} a ${q.scaleMax}` : null,
        primera: q.first,
        ultima: q.last,
        promedio: round(q.average),
      })),
    };
    sources.push('questionnaire');
  }

  return {
    user: `Datos de avance (JSON):\n${JSON.stringify(data)}\n\nEscribí el borrador con las secciones indicadas.`,
    sources,
  };
}
