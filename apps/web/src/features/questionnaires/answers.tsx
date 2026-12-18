import { type AnswerValue, checkAnswer, type QuestionnaireQuestion, type QuestionnaireResponse, type QuestionnaireResponseStatus, RESPONSE_STATUS_LABELS } from '@sn/shared';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/cn';
import { formatDate, formatNumber } from '@/lib/format';

/** "Semana del 14 dic 2026". */
export function weekLabel(periodStart: string): string {
  return `Semana del ${formatDate(periodStart)}`;
}

export function statusTone(status: QuestionnaireResponseStatus): 'neutral' | 'primary' | 'accent' | 'danger' {
  return status === 'submitted' ? 'primary' : status === 'pending' ? 'accent' : 'neutral';
}

export function StatusBadge({ status }: { status: QuestionnaireResponseStatus }) {
  return <Badge tone={statusTone(status)}>{RESPONSE_STATUS_LABELS[status]}</Badge>;
}

/** Una respuesta en texto, para leer o comparar. */
export function answerText(q: Pick<QuestionnaireQuestion, 'questionType' | 'scaleMax'>, value: AnswerValue | undefined): string {
  if (value == null || (Array.isArray(value) && value.length === 0) || value === '') return '';
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'number') return q.questionType === 'scale' && q.scaleMax != null ? `${value} de ${q.scaleMax}` : formatNumber(value, 2).replace(/[,.]00$/, '');
  return value;
}

/** Las preguntas con lo que contestó el cliente. */
export function AnswersList({ response }: { response: Pick<QuestionnaireResponse, 'questions' | 'answers'> }) {
  return (
    <dl className="space-y-4">
      {response.questions.map((q) => {
        const text = answerText(q, response.answers[q.id]);
        return (
          <div key={q.id}>
            <dt className="text-sm text-muted-foreground">{q.prompt}</dt>
            <dd className={cn('whitespace-pre-line', !text && 'text-muted-foreground')}>{text || 'Sin respuesta'}</dd>
          </div>
        );
      })}
    </dl>
  );
}

// -----------------------------------------------------------------------------
// Formulario para contestar (portal)
// -----------------------------------------------------------------------------

function initialValues(response: QuestionnaireResponse): Record<string, AnswerValue> {
  const out: Record<string, AnswerValue> = {};
  for (const q of response.questions) out[q.id] = response.answers[q.id] ?? (q.questionType === 'multiple_choice' ? [] : null);
  return out;
}

/**
 * Formulario del cuestionario. Revisa cada respuesta con las mismas reglas
 * que la API y manda todas juntas.
 */
export function AnswerForm({
  response,
  pending,
  serverError,
  serverFields,
  onSubmit,
  onCancel,
}: {
  response: QuestionnaireResponse;
  pending: boolean;
  serverError?: string;
  serverFields?: Record<string, string>;
  onSubmit: (answers: Array<{ questionId: string; value: AnswerValue }>) => void;
  onCancel?: () => void;
}) {
  const [values, setValues] = useState(() => initialValues(response));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (id: string, v: AnswerValue) => setValues((prev) => ({ ...prev, [id]: v }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const found: Record<string, string> = {};
    for (const q of response.questions) {
      const raw = values[q.id];
      const result = checkAnswer(q, typeof raw === 'string' && q.questionType === 'number' ? raw.replace(',', '.') : raw);
      if ('error' in result) found[q.id] = result.error;
    }
    setErrors(found);
    if (Object.keys(found).length) {
      document.getElementById(`q-${Object.keys(found)[0]}`)?.focus();
      return;
    }
    onSubmit(
      response.questions.map((q) => {
        const raw = values[q.id] ?? null;
        return { questionId: q.id, value: q.questionType === 'number' && typeof raw === 'string' ? (raw.trim() === '' ? null : Number(raw.replace(',', '.'))) : raw };
      }),
    );
  };

  // Los errores de la API vienen como "answers.3.value"; los pasamos a la pregunta.
  const fromServer: Record<string, string> = {};
  for (const [path, msg] of Object.entries(serverFields ?? {})) {
    const m = /^answers\.(\d+)/.exec(path);
    const q = m ? response.questions[Number(m[1])] : undefined;
    if (q) fromServer[q.id] = msg;
  }

  return (
    <form className="space-y-6" onSubmit={submit} noValidate>
      {response.questions.map((q, i) => {
        const id = `q-${q.id}`;
        const error = errors[q.id] ?? fromServer[q.id];
        const value = values[q.id];
        return (
          <fieldset key={q.id} className="space-y-2" aria-describedby={error ? `${id}-error` : undefined}>
            <legend id={`${id}-label`} className="font-medium">
              {i + 1}. {q.prompt}
              {!q.isRequired && <span className="text-sm font-normal text-muted-foreground"> (opcional)</span>}
            </legend>
            <QuestionInput id={id} question={q} value={value ?? null} onChange={(v) => set(q.id, v)} />
            {error && (
              <p id={`${id}-error`} className="text-sm text-destructive">
                {error}
              </p>
            )}
          </fieldset>
        );
      })}
      {serverError && !Object.keys(fromServer).length && <p className="text-sm text-destructive">{serverError}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'Enviando…' : response.status === 'submitted' ? 'Guardar cambios' : 'Enviar respuestas'}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancelar
          </Button>
        )}
      </div>
    </form>
  );
}

function QuestionInput({ id, question: q, value, onChange }: { id: string; question: QuestionnaireQuestion; value: AnswerValue; onChange: (v: AnswerValue) => void }) {
  switch (q.questionType) {
    case 'scale': {
      const min = q.scaleMin ?? 1;
      const max = q.scaleMax ?? 10;
      const steps = Array.from({ length: max - min + 1 }, (_, k) => min + k);
      return (
        <div className="space-y-1">
          <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={q.prompt}>
            {steps.map((n, k) => (
              <button
                key={n}
                id={k === 0 ? id : undefined}
                type="button"
                role="radio"
                aria-checked={value === n}
                onClick={() => onChange(value === n ? null : n)}
                className={cn(
                  'h-10 min-w-10 rounded-md border px-2 text-sm',
                  value === n ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted',
                )}
              >
                {n}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {min} es lo más bajo y {max} lo más alto.
          </p>
        </div>
      );
    }
    case 'yes_no':
      return (
        <div className="flex gap-2" role="radiogroup" aria-label={q.prompt}>
          {[true, false].map((b, k) => (
            <button
              key={String(b)}
              id={k === 0 ? id : undefined}
              type="button"
              role="radio"
              aria-checked={value === b}
              onClick={() => onChange(value === b ? null : b)}
              className={cn('h-10 rounded-md border px-4 text-sm', value === b ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted')}
            >
              {b ? 'Sí' : 'No'}
            </button>
          ))}
        </div>
      );
    case 'single_choice':
      return (
        <div className="space-y-1">
          {(q.options ?? []).map((o, k) => (
            <label key={o} className="flex items-center gap-2 text-sm">
              <input id={k === 0 ? id : undefined} type="radio" name={id} checked={value === o} onChange={() => onChange(o)} />
              {o}
            </label>
          ))}
        </div>
      );
    case 'multiple_choice': {
      const list = Array.isArray(value) ? value : [];
      return (
        <div className="space-y-1">
          {(q.options ?? []).map((o, k) => (
            <label key={o} className="flex items-center gap-2 text-sm">
              <input
                id={k === 0 ? id : undefined}
                type="checkbox"
                checked={list.includes(o)}
                onChange={(e) => onChange(e.target.checked ? [...list, o] : list.filter((x) => x !== o))}
              />
              {o}
            </label>
          ))}
        </div>
      );
    }
    case 'number':
      return (
        <Input
          id={id}
          aria-labelledby={`${id}-label`}
          inputMode="decimal"
          className="max-w-40"
          value={value == null ? '' : String(value)}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case 'text':
      return <Input id={id} aria-labelledby={`${id}-label`} maxLength={300} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} />;
    case 'long_text':
      return <Textarea id={id} aria-labelledby={`${id}-label`} rows={3} maxLength={4000} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} />;
  }
}
