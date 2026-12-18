import { QUESTION_TYPE_LABELS, QUESTION_TYPES, type QuestionnaireContentInput, type QuestionnaireTemplate, type QuestionType, questionnaireContentSchema } from '@sn/shared';
import { useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { fieldErrorsOf } from '@/lib/api';
import { zodFieldErrors } from '@/lib/zod-errors';

interface QuestionDraft {
  row: string;
  /** Llave estable (se conserva entre versiones); vacía en las preguntas nuevas. */
  key: string;
  prompt: string;
  questionType: QuestionType;
  scaleMin: string;
  scaleMax: string;
  /** Una opción por línea. */
  options: string;
  isRequired: boolean;
}

let seq = 0;
const nextRow = () => `q${++seq}`;

function toDraft(t: QuestionnaireTemplate) {
  return {
    name: t.name,
    description: t.description ?? '',
    questions: t.questions.map<QuestionDraft>((q) => ({
      row: nextRow(),
      key: q.key,
      prompt: q.prompt,
      questionType: q.questionType,
      scaleMin: q.scaleMin == null ? '1' : String(q.scaleMin),
      scaleMax: q.scaleMax == null ? '10' : String(q.scaleMax),
      options: (q.options ?? []).join('\n'),
      isRequired: q.isRequired,
    })),
  };
}

const blankQuestion = (): QuestionDraft => ({
  row: nextRow(),
  key: '',
  prompt: '',
  questionType: 'scale',
  scaleMin: '1',
  scaleMax: '10',
  options: '',
  isRequired: true,
});

function toInput(d: ReturnType<typeof toDraft>): QuestionnaireContentInput {
  const int = (v: string) => (v.trim() === '' ? null : Number(v));
  return {
    name: d.name,
    description: d.description,
    questions: d.questions.map((q) => ({
      key: q.key || null,
      prompt: q.prompt,
      questionType: q.questionType,
      scaleMin: int(q.scaleMin),
      scaleMax: int(q.scaleMax),
      options: q.options
        .split('\n')
        .map((o) => o.trim())
        .filter(Boolean),
      isRequired: q.isRequired,
    })),
  };
}

/** Editor del borrador de un cuestionario. Se guarda completo. */
export function QuestionnaireEditor({
  template,
  onSave,
  onClose,
}: {
  template: QuestionnaireTemplate;
  onSave: (content: QuestionnaireContentInput) => Promise<QuestionnaireTemplate>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(() => toDraft(template));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const setQ = (row: string, patch: Partial<QuestionDraft>) => {
    setSaved(false);
    setDraft((d) => ({ ...d, questions: d.questions.map((q) => (q.row === row ? { ...q, ...patch } : q)) }));
  };
  const move = (i: number, j: number) =>
    setDraft((d) => {
      const qs = [...d.questions];
      const a = qs[i];
      const b = qs[j];
      if (!a || !b) return d;
      qs[i] = b;
      qs[j] = a;
      return { ...d, questions: qs };
    });

  const save = async (close: boolean) => {
    const input = toInput(draft);
    const parsed = questionnaireContentSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      setServerError('Revisá los campos marcados.');
      return;
    }
    setSaving(true);
    setErrors({});
    setServerError(null);
    try {
      const t = await onSave(input);
      // Las preguntas nuevas reciben su llave al guardar; la conservamos.
      setDraft((d) => ({
        ...d,
        questions: d.questions.map((q, i) => ({ ...q, key: t.questions[i]?.key ?? q.key })),
      }));
      setSaved(true);
      if (close) onClose();
    } catch (err) {
      setErrors(fieldErrorsOf(err) ?? {});
      setServerError(err instanceof Error ? err.message : 'No se pudo guardar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">Editar cuestionario</h1>
          <p className="text-muted-foreground">
            Versión {template.version} en borrador. Los clientes siguen recibiendo la versión publicada hasta que publiqués esta.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={saving} onClick={() => save(false)}>
            {saving ? 'Guardando…' : 'Guardar'}
          </Button>
          <Button disabled={saving} onClick={() => save(true)}>
            Guardar y cerrar
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cerrar sin guardar
          </Button>
        </div>
      </div>
      {serverError && <Alert>{serverError}</Alert>}
      {saved && <Alert tone="info">Borrador guardado.</Alert>}

      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-2">
          <FormField id="qt-name" label="Nombre" error={errors.name}>
            <Input id="qt-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </FormField>
          <FormField id="qt-desc" label="Descripción (opcional)" error={errors.description}>
            <Input id="qt-desc" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          </FormField>
        </CardContent>
      </Card>
      {errors.questions && <Alert>{errors.questions}</Alert>}

      {draft.questions.map((q, i) => {
        const p = `questions.${i}`;
        const id = `qq-${q.row}`;
        return (
          <Card key={q.row}>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">Pregunta {i + 1}</CardTitle>
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label="Subir">
                  ↑
                </Button>
                <Button variant="ghost" size="sm" disabled={i === draft.questions.length - 1} onClick={() => move(i, i + 1)} aria-label="Bajar">
                  ↓
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setDraft((d) => ({ ...d, questions: d.questions.filter((x) => x.row !== q.row) }))}
                >
                  Quitar
                </Button>
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-[1fr_12rem]">
              <FormField id={`${id}-prompt`} label="Pregunta" error={errors[`${p}.prompt`] ?? errors[`${p}.key`]}>
                <Input id={`${id}-prompt`} value={q.prompt} onChange={(e) => setQ(q.row, { prompt: e.target.value })} />
              </FormField>
              <FormField id={`${id}-type`} label="Respuesta" error={errors[`${p}.questionType`]}>
                <Select id={`${id}-type`} value={q.questionType} onChange={(e) => setQ(q.row, { questionType: e.target.value as QuestionType })}>
                  {QUESTION_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {QUESTION_TYPE_LABELS[t]}
                    </option>
                  ))}
                </Select>
              </FormField>
              {q.questionType === 'scale' && (
                <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:max-w-sm">
                  <FormField id={`${id}-min`} label="Desde" error={errors[`${p}.scaleMin`]}>
                    <Input id={`${id}-min`} inputMode="numeric" value={q.scaleMin} onChange={(e) => setQ(q.row, { scaleMin: e.target.value })} />
                  </FormField>
                  <FormField id={`${id}-max`} label="Hasta" error={errors[`${p}.scaleMax`]}>
                    <Input id={`${id}-max`} inputMode="numeric" value={q.scaleMax} onChange={(e) => setQ(q.row, { scaleMax: e.target.value })} />
                  </FormField>
                </div>
              )}
              {(q.questionType === 'single_choice' || q.questionType === 'multiple_choice') && (
                <div className="sm:col-span-2">
                  <FormField id={`${id}-opts`} label="Opciones (una por línea)" error={errors[`${p}.options`] ?? errors[`${p}.options.0`]}>
                    <Textarea id={`${id}-opts`} rows={4} value={q.options} onChange={(e) => setQ(q.row, { options: e.target.value })} />
                  </FormField>
                </div>
              )}
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" checked={q.isRequired} onChange={(e) => setQ(q.row, { isRequired: e.target.checked })} />
                Obligatoria
              </label>
            </CardContent>
          </Card>
        );
      })}
      <Button variant="outline" disabled={draft.questions.length >= 30} onClick={() => setDraft((d) => ({ ...d, questions: [...d.questions, blankQuestion()] }))}>
        Agregar pregunta
      </Button>
    </div>
  );
}
