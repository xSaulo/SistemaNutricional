import { type AnswerValue, checkAnswer, type QuestionnaireQuestion, type QuestionnaireResponse, type QuestionnaireResponseStatus, RESPONSE_STATUS_LABELS } from '@sn/shared';
import { ArrowLeft, ArrowRight, Check, LoaderCircle, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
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

  // Una pregunta a la vez (D147): avance arriba, Siguiente revisa la pregunta y
  // las de escala o sí/no avanzan solas al tocar una respuesta.
  const total = response.questions.length;
  const [index, setIndex] = useState(0);
  const [dir, setDir] = useState<'next' | 'back'>('next');
  const q = response.questions[index]!;
  const last = index === total - 1;
  const answered = (qq: QuestionnaireQuestion) => {
    const v = values[qq.id];
    return Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined && v !== '';
  };
  const doneCount = response.questions.filter(answered).length;
  const go = (i: number) => {
    setDir(i > index ? 'next' : 'back');
    setIndex(Math.max(0, Math.min(total - 1, i)));
  };
  const next = () => {
    const raw = values[q.id];
    const result = checkAnswer(q, typeof raw === 'string' && q.questionType === 'number' ? raw.replace(',', '.') : raw);
    if ('error' in result) {
      setErrors((e) => ({ ...e, [q.id]: result.error }));
      return;
    }
    setErrors((e) => {
      const { [q.id]: _gone, ...rest } = e;
      return rest;
    });
    go(index + 1);
  };
  const answerAndMaybeAdvance = (v: AnswerValue) => {
    set(q.id, v);
    if ((q.questionType === 'scale' || q.questionType === 'yes_no') && v !== null && !last) setTimeout(() => go(index + 1), 380);
  };
  // Al enviar con errores, ir a la primera pregunta que tiene uno.
  const firstError = response.questions.findIndex((qq) => errors[qq.id] || fromServer[qq.id]);
  const errorKey = Object.keys(errors).join() + Object.keys(fromServer).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (firstError >= 0 && firstError !== index) go(firstError);
  }, [errorKey]);

  if (total === 0) return null;
  const id = `q-${q.id}`;
  const error = errors[q.id] ?? fromServer[q.id];
  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        if (!last) {
          e.preventDefault();
          next();
          return;
        }
        submit(e);
      }}
      noValidate
    >
      <div className="space-y-2">
        <div className="flex items-center justify-between text-sm">
          <span className="font-semibold text-primary">
            Pregunta {index + 1} de {total}
          </span>
          <span className="text-muted-foreground">{doneCount === total ? '¡Todas contestadas!' : `${doneCount} contestadas`}</span>
        </div>
        <div className="flex gap-1" aria-hidden>
          {response.questions.map((qq, k) => (
            <button
              key={qq.id}
              type="button"
              tabIndex={-1}
              onClick={() => go(k)}
              className={cn(
                'h-1.5 flex-1 rounded-full transition-colors duration-300',
                errors[qq.id] || fromServer[qq.id] ? 'bg-destructive' : answered(qq) ? 'bg-primary' : k === index ? 'bg-primary/40' : 'bg-muted-foreground/15',
              )}
            />
          ))}
        </div>
      </div>

      <fieldset key={q.id} className={cn('min-h-40 space-y-4', dir === 'next' ? 'step-next' : 'step-back')} aria-describedby={error ? `${id}-error` : undefined}>
        <legend id={`${id}-label`} className="text-xl font-bold leading-snug">
          {q.prompt}
          {!q.isRequired && <span className="ml-1 text-sm font-normal text-muted-foreground">(opcional)</span>}
        </legend>
        <QuestionInput id={id} question={q} value={values[q.id] ?? null} onChange={answerAndMaybeAdvance} />
        {error && (
          <p key={error} id={`${id}-error`} className="animate-shake text-sm text-destructive">
            {error}
          </p>
        )}
      </fieldset>

      {serverError && !Object.keys(fromServer).length && <p className="text-sm text-destructive">{serverError}</p>}
      <div className="flex items-center gap-2">
        {index > 0 ? (
          <Button type="button" variant="ghost" onClick={() => go(index - 1)}>
            <ArrowLeft className="size-4" aria-hidden />
            Atrás
          </Button>
        ) : (
          onCancel && (
            <Button type="button" variant="ghost" onClick={onCancel}>
              Cancelar
            </Button>
          )
        )}
        <div className="ml-auto">
          {last ? (
            <Button type="submit" disabled={pending} className="min-w-40">
              {pending ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Send className="size-4" aria-hidden />}
              {pending ? 'Enviando…' : response.status === 'submitted' ? 'Guardar cambios' : 'Enviar respuestas'}
            </Button>
          ) : (
            <Button type="submit">
              {answered(q) || q.isRequired ? 'Siguiente' : 'Saltar'}
              <ArrowRight className="size-4" aria-hidden />
            </Button>
          )}
        </div>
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
          <div className={cn("grid gap-2 sm:flex", steps.length > 6 ? "grid-cols-5" : "grid-cols-3")} role="radiogroup" aria-label={q.prompt}>
            {steps.map((n, k) => (
              <button
                key={n}
                id={k === 0 ? id : undefined}
                type="button"
                role="radio"
                aria-checked={value === n}
                onClick={() => onChange(value === n ? null : n)}
                className={cn(
                  'h-12 min-w-0 flex-1 rounded-xl border px-2 text-base font-semibold tabular-nums transition-[background-color,border-color,color,transform] duration-200 active:scale-95',
                  value === n ? 'scale-105 border-primary bg-primary text-primary-foreground shadow-md' : 'bg-card hover:border-primary/40 hover:bg-secondary/50',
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
        <div className="flex max-w-md gap-3" role="radiogroup" aria-label={q.prompt}>
          {[true, false].map((b, k) => (
            <button
              key={String(b)}
              id={k === 0 ? id : undefined}
              type="button"
              role="radio"
              aria-checked={value === b}
              onClick={() => onChange(value === b ? null : b)}
              className={cn(
                'h-14 flex-1 rounded-xl border px-6 text-base font-semibold transition-[background-color,border-color,color,transform] duration-200 active:scale-95',
                value === b ? 'scale-[1.02] border-primary bg-primary text-primary-foreground shadow-md' : 'bg-card hover:border-primary/40 hover:bg-secondary/50',
              )}
            >
              {b ? 'Sí' : 'No'}
            </button>
          ))}
        </div>
      );
    case 'single_choice':
      return (
        <div className="space-y-2">
          {(q.options ?? []).map((o, k) => (
            <OptionRow key={o} type="radio" id={k === 0 ? id : undefined} name={id} label={o} checked={value === o} onChange={() => onChange(o)} />
          ))}
        </div>
      );
    case 'multiple_choice': {
      const list = Array.isArray(value) ? value : [];
      return (
        <div className="space-y-2">
          {(q.options ?? []).map((o, k) => (
            <OptionRow
              key={o}
              type="checkbox"
              id={k === 0 ? id : undefined}
              name={id}
              label={o}
              checked={list.includes(o)}
              onChange={(on) => onChange(on ? [...list, o] : list.filter((x) => x !== o))}
            />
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

function OptionRow({ type, id, name, label, checked, onChange }: { type: 'radio' | 'checkbox'; id?: string; name: string; label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="block cursor-pointer select-none">
      <input id={id} type={type} name={name} checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span
        className={cn(
          'flex items-center gap-3 rounded-xl border p-3.5 text-base transition-[background-color,border-color,box-shadow] duration-200 peer-focus-visible:ring-4 peer-focus-visible:ring-primary/20',
          checked ? 'border-primary bg-secondary shadow-[0_0_0_1px_var(--primary)]' : 'bg-card hover:border-primary/40',
        )}
      >
        <span
          aria-hidden
          className={cn(
            'grid size-5 shrink-0 place-items-center border transition-colors',
            type === 'radio' ? 'rounded-full' : 'rounded-md',
            checked ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card',
          )}
        >
          {checked && <Check className="animate-check size-3.5" strokeWidth={3} />}
        </span>
        {label}
      </span>
    </label>
  );
}
