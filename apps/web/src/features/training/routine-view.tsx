import { type Routine, type RoutineExercise, type RoutineSession, WEEKDAY_BITS } from '@sn/shared';
import type { ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const DAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

/** Días de una sesión en palabras: «lunes, miércoles y viernes», «todos los días» o «cuando quiera». */
export function sessionDays(mask: number): string {
  if (mask === 0) return 'Sin día fijo';
  if (mask === 127) return 'Todos los días';
  const days = WEEKDAY_BITS.map((bit, i) => (mask & bit ? DAY_NAMES[i] : null)).filter((d): d is string => !!d);
  const text = days.length > 1 ? `${days.slice(0, -1).join(', ')} y ${days.at(-1)}` : (days[0] ?? '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Lo que se le pide en un ejercicio, solo con lo que tiene valor:
 * «3 × 10-12 · 20 kg · RPE 8 · tempo 3-1-1 · descanso 90 s» o «20 min · 3 km».
 */
export function prescription(
  e: Pick<RoutineExercise, 'sets' | 'reps' | 'load' | 'restSeconds' | 'tempo'> & Partial<Pick<RoutineExercise, 'effort' | 'duration' | 'distance'>>,
): string {
  const volume = e.sets && e.reps ? `${e.sets} × ${e.reps}` : e.sets ? `${e.sets} series` : e.reps ? `${e.reps} repeticiones` : null;
  return [
    volume,
    e.duration,
    e.distance,
    e.load,
    // Un número solo («8») se lee como RPE.
    e.effort && /^\d+([.,]\d+)?$/.test(e.effort.trim()) ? `RPE ${e.effort.trim()}` : e.effort,
    e.tempo ? `tempo ${e.tempo}` : null,
    e.restSeconds != null ? `descanso ${e.restSeconds} s` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function SessionExercises({ session, extra }: { session: RoutineSession; extra?: (e: RoutineExercise) => ReactNode }) {
  return (
    <ol className="divide-y">
      {session.exercises.map((e, i) => (
        <li key={e.id} className="flex gap-3 py-2">
          <span className="w-8 shrink-0 text-sm font-medium text-muted-foreground">{e.blockLabel ?? i + 1}</span>
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium">{e.exerciseName}</p>
            {prescription(e) && <p className="text-muted-foreground">{prescription(e)}</p>}
            {e.notes && <p className="whitespace-pre-line text-muted-foreground">{e.notes}</p>}
            {extra?.(e)}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Rutina en modo lectura, para el equipo. */
export function RoutineView({ routine }: { routine: Routine }) {
  return (
    <div className="space-y-4">
      {(routine.goal || routine.notes) && (
        <Card>
          <CardContent className="space-y-1 pt-6 text-sm">
            {routine.goal && (
              <p>
                <span className="text-muted-foreground">Objetivo: </span>
                {routine.goal}
              </p>
            )}
            {routine.notes && <p className="whitespace-pre-line">{routine.notes}</p>}
          </CardContent>
        </Card>
      )}
      {routine.sessions.length === 0 && <p className="text-sm text-muted-foreground">La rutina todavía no tiene sesiones.</p>}
      {routine.sessions.map((s) => (
        <Card key={s.id}>
          <CardHeader>
            <CardTitle>{s.name}</CardTitle>
            <p className="text-sm text-muted-foreground">
              {[sessionDays(s.daysOfWeek), s.scheduledTime, s.focus].filter(Boolean).join(' · ')}
            </p>
          </CardHeader>
          <CardContent>
            {s.notes && <p className="mb-2 whitespace-pre-line text-sm">{s.notes}</p>}
            <SessionExercises session={s} />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
