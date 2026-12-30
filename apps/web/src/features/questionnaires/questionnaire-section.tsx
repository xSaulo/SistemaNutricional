import {
  DAY_OF_WEEK_LABELS,
  type QuestionnaireComparison,
  type QuestionnaireOverview,
  type QuestionnaireResponse,
  type QuestionnaireSchedule,
  type QuestionnaireScheduleInput,
  questionnaireScheduleInputSchema,
  sentence,
} from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ClipboardList } from 'lucide-react';
import { FormField } from '@/components/form-field';
import { celebrate } from '@/components/form/celebrate';
import { ChoiceTiles, SwitchField } from '@/components/form/choices';
import { FormPage } from '@/components/form/form-sheet';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { api, fieldErrorsOf } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { AnswersList, answerText, StatusBadge, weekLabel } from './answers';
import {
  questionnaireKeys,
  useQuestionnaireComparison,
  useQuestionnaireHistory,
  useQuestionnaireOverview,
  useQuestionnaireResponse,
  useQuestionnaireTemplates,
} from './queries';
import { Loading } from '@/components/loading';
import { BackButton } from '@/components/back-button';

const AnswerChart = lazy(() => import('./answer-chart'));

const WINDOWS = [
  { hours: 24, label: '1 día' },
  { hours: 48, label: '2 días' },
  { hours: 72, label: '3 días' },
  { hours: 96, label: '4 días' },
  { hours: 168, label: '7 días' },
];

function windowLabel(hours: number): string {
  return WINDOWS.find((w) => w.hours === hours)?.label ?? (hours % 24 === 0 ? `${hours / 24} días` : `${hours} horas`);
}

/** "Los lunes a las 08:00, cada 2 semanas, con 2 días para contestar." */
export function scheduleSentence(s: Pick<QuestionnaireSchedule, 'dayOfWeek' | 'sendTime' | 'everyNWeeks' | 'responseWindowHours'>): string {
  const day = DAY_OF_WEEK_LABELS[s.dayOfWeek as keyof typeof DAY_OF_WEEK_LABELS];
  const every = s.everyNWeeks === 1 ? 'cada semana' : `cada ${s.everyNWeeks} semanas`;
  return `Los ${day === 'sábado' || day === 'domingo' ? `${day}s` : day} a las ${s.sendTime}, ${every}, con ${windowLabel(s.responseWindowHours)} para contestar.`;
}

/**
 * Cuestionario semanal del cliente, para el equipo: el horario de envío, el
 * último cuestionario, la comparación de semanas y el historial con la
 * revisión del profesional.
 */
export function QuestionnaireSection({ clientId, editable }: { clientId: string; editable: boolean }) {
  const overview = useQuestionnaireOverview(clientId);
  const [params, setParams] = useSearchParams();
  const selected = params.get('respuesta');
  const select = (id: string | null) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (id) next.set('respuesta', id);
        else next.delete('respuesta');
        return next;
      },
      { replace: true },
    );

  if (overview.isPending) return <Loading />;
  if (overview.error) return <Alert>{overview.error.message}</Alert>;
  const o = overview.data;

  if (selected) return <ResponseDetail clientId={clientId} id={selected} editable={editable} onBack={() => select(null)} />;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <ScheduleCard clientId={clientId} overview={o} editable={editable} />
        <Card>
          <CardHeader>
            <CardTitle>Último cuestionario</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {!o.latest ? (
              <p className="text-muted-foreground">Todavía no le ha llegado ningún cuestionario.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{weekLabel(o.latest.periodStart)}</span>
                  <StatusBadge status={o.latest.status} />
                </div>
                <p className="text-muted-foreground">
                  {o.latest.status === 'submitted'
                    ? sentence(`Contestado el ${formatDateTime(o.latest.submittedAt)}`)
                    : o.latest.status === 'pending'
                      ? sentence(`Puede contestarlo hasta el ${formatDateTime(o.latest.dueAt)}`)
                      : sentence(`El plazo venció el ${formatDateTime(o.latest.dueAt)}`)}
                  {o.latest.reviewedAt && ` Revisado por ${o.latest.reviewedByName ?? 'el equipo'}.`}
                </p>
                {o.latest.status === 'submitted' && (
                  <Button variant="outline" size="sm" onClick={() => select(o.latest!.id)}>
                    {o.latest.reviewedAt ? 'Ver respuestas' : 'Revisar respuestas'}
                  </Button>
                )}
              </>
            )}
            {o.toReview > 0 && (
              <p>{o.toReview === 1 ? 'Hay 1 cuestionario contestado sin revisar.' : `Hay ${o.toReview} cuestionarios contestados sin revisar.`}</p>
            )}
          </CardContent>
        </Card>
      </div>
      <ComparisonCard clientId={clientId} onOpen={select} />
      <HistoryCard clientId={clientId} onOpen={select} />
    </div>
  );
}

// -----------------------------------------------------------------------------
// Horario
// -----------------------------------------------------------------------------

function ScheduleCard({ clientId, overview: o, editable }: { clientId: string; overview: QuestionnaireOverview; editable: boolean }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const s = o.schedule;
  const sendNow = useMutation({
    mutationFn: () => api<QuestionnaireResponse>(`/clients/${clientId}/questionnaire/send-now`, { method: 'POST' }),
    onSuccess: (r) => {
      setNotice(sentence(`Listo. Lo verá en su portal y puede contestarlo hasta el ${formatDateTime(r.dueAt)}`));
      return qc.invalidateQueries({ queryKey: questionnaireKeys.overview(clientId) });
    },
  });

  if (editing || (!s && editable)) {
    return (
      <ScheduleForm
        clientId={clientId}
        schedule={s}
        onDone={(saved) => {
          setEditing(false);
          if (saved) setNotice(null);
        }}
        canCancel={!!s}
      />
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Envío</CardTitle>
        <CardDescription>El cuestionario aparece en el portal del cliente el día y la hora indicados (hora de {o.timeZone}).</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!s ? (
          <p className="text-muted-foreground">Este cliente todavía no tiene cuestionario semanal.</p>
        ) : (
          <>
            <p>
              <span className="font-medium">
                {s.templateName} (versión {s.templateVersion})
              </span>
              {!s.isActive && <span className="text-muted-foreground"> · en pausa</span>}
            </p>
            <p>{scheduleSentence(s)}</p>
            <p className="text-muted-foreground">{s.nextSendAt ? sentence(`Próximo envío: ${formatDateTime(s.nextSendAt)}`) : 'No hay envíos programados.'}</p>
          </>
        )}
        {notice && <Alert tone="info">{notice}</Alert>}
        {sendNow.error && <Alert>{sendNow.error.message}</Alert>}
        {editable && s && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              Cambiar
            </Button>
            <Button variant="outline" size="sm" disabled={sendNow.isPending} onClick={() => sendNow.mutate()}>
              {sendNow.isPending ? 'Enviando…' : 'Enviar ahora'}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ScheduleForm({
  clientId,
  schedule: s,
  onDone,
  canCancel,
}: {
  clientId: string;
  schedule: QuestionnaireSchedule | null;
  onDone: (saved: boolean) => void;
  canCancel: boolean;
}) {
  const qc = useQueryClient();
  const templates = useQuestionnaireTemplates(false);
  const published = (templates.data ?? []).filter((t) => t.status === 'published');
  const [form, setForm] = useState({
    templateId: s?.templateId ?? '',
    dayOfWeek: String(s?.dayOfWeek ?? 7),
    sendTime: s?.sendTime ?? '18:00',
    everyNWeeks: String(s?.everyNWeeks ?? 1),
    responseWindowHours: String(s?.responseWindowHours ?? 48),
    startsOn: s?.startsOn ?? '',
    isActive: s?.isActive ?? true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const templateId = form.templateId || published.find((t) => t.isPlatform)?.id || published[0]?.id || '';
  const save = useMutation({
    mutationFn: (input: QuestionnaireScheduleInput) => api<QuestionnaireOverview>(`/clients/${clientId}/questionnaire/schedule`, { method: 'PUT', body: input }),
    onSuccess: (o) => {
      qc.setQueryData(questionnaireKeys.overview(clientId), o);
      qc.invalidateQueries({ queryKey: ['questionnaire-templates'] });
      celebrate({ title: s ? 'Envío actualizado' : 'Cuestionario programado', description: 'Le llega en su portal el día y la hora elegidos.' });
      onDone(true);
    },
    onError: (err) => setErrors(fieldErrorsOf(err)),
  });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const input: QuestionnaireScheduleInput = { ...form, templateId, startsOn: form.startsOn || null };
    const parsed = questionnaireScheduleInputSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(input);
  };
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const pick = (value: string, current: string, onPick: (v: string) => void, label: string) => (
    <button
      key={value}
      type="button"
      aria-pressed={current === value}
      onClick={() => onPick(value)}
      className={cn(
        'rounded-full border px-3.5 py-1.5 text-sm font-medium transition-[background-color,border-color,color,transform] duration-200 active:scale-95',
        current === value ? 'border-primary bg-primary text-primary-foreground shadow-sm' : 'bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground',
      )}
    >
      {label}
    </button>
  );

  return (
    <FormPage
      onClose={canCancel ? () => onDone(false) : undefined}
      onSubmit={submit}
      icon={ClipboardList}
      tone="bg-violet-soft text-violet-soft-foreground"
      eyebrow="Cuestionario semanal"
      title={s ? 'Cambiar el envío' : 'Programar el cuestionario semanal'}
      description="El cliente lo ve en su portal desde el día y la hora indicados, y lo contesta dentro del plazo."
      pending={save.isPending}
      submitDisabled={!templateId}
      error={save.error && !Object.keys(errors).length ? save.error.message : null}
    >
      <FormField id="qs-template" label="Cuestionario" group error={errors.templateId}>
        <ChoiceTiles
          name="qs-template"
          size="sm"
          columns="sm:grid-cols-2"
          options={published.map((t) => ({
            value: t.id,
            label: t.name,
            description: t.isPlatform ? 'De la plataforma' : `Versión ${t.version}`,
            icon: ClipboardList,
            tone: 'bg-violet-soft text-violet-soft-foreground',
          }))}
          value={templateId}
          onChange={(id) => set({ templateId: id })}
        />
      </FormField>
      <FormField id="qs-day" label="Día" group error={errors.dayOfWeek}>
        <div className="flex flex-wrap gap-1.5" data-choice-filled="true">
          {Object.entries(DAY_OF_WEEK_LABELS).map(([n, label]) => pick(n, form.dayOfWeek, (v) => set({ dayOfWeek: v }), label.charAt(0).toUpperCase() + label.slice(1, 3)))}
        </div>
      </FormField>
      <FormField id="qs-time" label="Hora" error={errors.sendTime}>
        <Input id="qs-time" type="time" className="sm:w-40" value={form.sendTime} onChange={(e) => set({ sendTime: e.target.value })} />
      </FormField>
      <FormField id="qs-every" label="Frecuencia" group error={errors.everyNWeeks}>
        <div className="flex flex-wrap gap-1.5" data-choice-filled="true">
          {[1, 2, 3, 4].map((n) => pick(String(n), form.everyNWeeks, (v) => set({ everyNWeeks: v }), n === 1 ? 'Cada semana' : `Cada ${n} semanas`))}
        </div>
      </FormField>
      <FormField id="qs-window" label="Plazo para contestar" group error={errors.responseWindowHours}>
        <div className="flex flex-wrap gap-1.5" data-choice-filled="true">
          {!WINDOWS.some((w) => String(w.hours) === form.responseWindowHours) &&
            pick(form.responseWindowHours, form.responseWindowHours, (v) => set({ responseWindowHours: v }), windowLabel(Number(form.responseWindowHours)))}
          {WINDOWS.map((w) => pick(String(w.hours), form.responseWindowHours, (v) => set({ responseWindowHours: v }), w.label))}
        </div>
      </FormField>
      <FormField id="qs-start" label="Desde (opcional)" error={errors.startsOn}>
        <Input id="qs-start" type="date" className="sm:w-56" value={form.startsOn} onChange={(e) => set({ startsOn: e.target.value })} />
      </FormField>
      <SwitchField id="qs-active" label="Activo" description="Mientras esté apagado no se envía." checked={form.isActive} onChange={(v) => set({ isActive: v })} />
    </FormPage>
  );
}

// -----------------------------------------------------------------------------
// Comparación de semanas
// -----------------------------------------------------------------------------

function ComparisonCard({ clientId, onOpen }: { clientId: string; onOpen: (id: string) => void }) {
  const [weeks, setWeeks] = useState(8);
  const data = useQuestionnaireComparison(clientId, weeks);
  const c = data.data;
  const scales = c?.questions.filter((q) => q.questionType === 'scale') ?? [];
  const [chartKey, setChartKey] = useState('');
  const chartQ = scales.find((q) => q.key === chartKey) ?? scales[0];

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>Semana a semana</CardTitle>
          <CardDescription>Las respuestas de las últimas semanas, lado a lado.</CardDescription>
        </div>
        <Select aria-label="Período" value={String(weeks)} onChange={(e) => setWeeks(Number(e.target.value))} className="w-auto">
          <option value="4">Últimas 4 semanas</option>
          <option value="8">Últimas 8 semanas</option>
          <option value="12">Últimas 12 semanas</option>
          <option value="26">Últimos 6 meses</option>
        </Select>
      </CardHeader>
      <CardContent className="space-y-4">
        {data.error && <Alert>{data.error.message}</Alert>}
        {data.isPending && <Loading />}
        {c && c.responses.length === 0 && <p className="text-sm text-muted-foreground">No hay cuestionarios en este período.</p>}
        {c && c.responses.length > 0 && (
          <>
            {chartQ && (
              <div className="space-y-2">
                {scales.length > 1 && (
                  <Select aria-label="Pregunta del gráfico" value={chartQ.key} onChange={(e) => setChartKey(e.target.value)} className="w-auto max-w-full">
                    {scales.map((q) => (
                      <option key={q.key} value={q.key}>
                        {q.prompt}
                      </option>
                    ))}
                  </Select>
                )}
                <Suspense fallback={<div className="h-56" />}>
                  <AnswerChart
                    label={chartQ.prompt}
                    min={chartQ.scaleMin ?? 1}
                    max={chartQ.scaleMax ?? 10}
                    points={c.responses.map((r) => {
                      const v = r.answers[chartQ.key];
                      return { periodStart: r.periodStart, value: typeof v === 'number' ? v : null };
                    })}
                  />
                </Suspense>
              </div>
            )}
            <ComparisonTable comparison={c} onOpen={onOpen} />
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ComparisonTable({ comparison: c, onOpen }: { comparison: QuestionnaireComparison; onOpen: (id: string) => void }) {
  // Lo más reciente primero, para que se vea sin desplazarse.
  const cols = [...c.responses].reverse();
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-max text-sm">
        <thead>
          <tr className="border-b text-left">
            <th className="sticky left-0 bg-card py-2 pr-3 font-medium">Pregunta</th>
            {cols.map((r) => (
              <th key={r.id} className="px-3 py-2 font-medium">
                <button type="button" className="text-primary hover:underline" onClick={() => onOpen(r.id)} disabled={r.status !== 'submitted'}>
                  {formatDate(r.periodStart)}
                </button>
                {r.status !== 'submitted' && <span className="block text-xs font-normal text-muted-foreground">{r.status === 'pending' ? 'Por contestar' : 'Sin contestar'}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {c.questions.map((q) => (
            <tr key={q.key} className="border-b align-top last:border-0">
              <th scope="row" className="sticky left-0 max-w-56 bg-card py-2 pr-3 text-left font-normal text-muted-foreground">
                {q.prompt}
              </th>
              {cols.map((r) => {
                const text = answerText(q, r.answers[q.key]);
                const long = q.questionType === 'long_text' || q.questionType === 'text';
                return (
                  <td key={r.id} className={cn('px-3 py-2', long && 'max-w-56 whitespace-normal')} title={long ? text : undefined}>
                    {text ? (long && text.length > 80 ? `${text.slice(0, 80)}…` : text) : <span className="text-muted-foreground">—</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Historial y detalle
// -----------------------------------------------------------------------------

function HistoryCard({ clientId, onOpen }: { clientId: string; onOpen: (id: string) => void }) {
  const list = useQuestionnaireHistory(clientId);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>Historial</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {list.error && <Alert>{list.error.message}</Alert>}
        {list.isPending && <Loading />}
        {list.data && items.length === 0 && <p className="text-sm text-muted-foreground">Sin cuestionarios todavía.</p>}
        {items.length > 0 && (
          <ul className="divide-y rounded-md border">
            {items.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-muted/60 disabled:hover:bg-transparent"
                  disabled={r.status !== 'submitted'}
                  onClick={() => onOpen(r.id)}
                >
                  <span>
                    <span className="font-medium">{weekLabel(r.periodStart)}</span>
                    <span className="block text-xs text-muted-foreground">
                      {r.templateName} · versión {r.templateVersion}
                      {r.reviewedAt && ` · revisado por ${r.reviewedByName ?? 'el equipo'}`}
                    </span>
                  </span>
                  <StatusBadge status={r.status} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {list.hasNextPage && (
          <Button variant="outline" size="sm" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
            {list.isFetchingNextPage ? 'Cargando…' : 'Ver más'}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function ResponseDetail({ clientId, id, editable, onBack }: { clientId: string; id: string; editable: boolean; onBack: () => void }) {
  const qc = useQueryClient();
  const response = useQuestionnaireResponse(clientId, id);
  const [notes, setNotes] = useState<string | null>(null);
  const review = useMutation({
    mutationFn: (body: { notes: string }) => api<QuestionnaireResponse>(`/clients/${clientId}/questionnaire/responses/${id}/review`, { method: 'POST', body }),
    onSuccess: (r) => {
      qc.setQueryData(questionnaireKeys.response(clientId, id), r);
      setNotes(null);
      return Promise.all([
        qc.invalidateQueries({ queryKey: questionnaireKeys.overview(clientId), exact: true }),
        qc.invalidateQueries({ queryKey: questionnaireKeys.history(clientId) }),
        qc.invalidateQueries({ queryKey: questionnaireKeys.reviews }),
        qc.invalidateQueries({ queryKey: ['reports'] }),
      ]);
    },
  });

  if (response.isPending) return <Loading />;
  if (response.error)
    return (
      <div className="space-y-3">
        <Alert>{response.error.message}</Alert>
        <BackButton onClick={onBack} where="al cuestionario" />
      </div>
    );
  const r = response.data;
  const value = notes ?? r.professionalNotes ?? '';

  return (
    <div className="space-y-4">
      <BackButton onClick={onBack} where="al cuestionario" />
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{weekLabel(r.periodStart)}</h2>
        <StatusBadge status={r.status} />
      </div>
      <p className="text-sm text-muted-foreground">
        {r.templateName} (versión {r.templateVersion})
        {r.submittedAt && ` · contestado el ${formatDateTime(r.submittedAt)}`}
        {r.editable && ' · el cliente todavía puede corregirlo'}
      </p>
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card>
          <CardContent className="pt-6">
            <AnswersList response={r} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Revisión</CardTitle>
            <CardDescription>Las notas son para el equipo; el cliente no las ve.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {r.reviewedAt && (
              <p>
                {sentence(`Revisado por ${r.reviewedByName ?? 'el equipo'} el ${formatDateTime(r.reviewedAt)}`)}
              </p>
            )}
            {r.status !== 'submitted' ? (
              <p className="text-muted-foreground">Se revisa cuando el cliente lo conteste.</p>
            ) : editable ? (
              <>
                <FormField id="qr-notes" label="Notas" error={fieldErrorsOf(review.error).notes}>
                  <Textarea id="qr-notes" rows={5} value={value} onChange={(e) => setNotes(e.target.value)} />
                </FormField>
                {review.error && !fieldErrorsOf(review.error).notes && <Alert>{review.error.message}</Alert>}
                <Button disabled={review.isPending} onClick={() => review.mutate({ notes: value })}>
                  {review.isPending ? 'Guardando…' : r.reviewedAt ? 'Guardar notas' : 'Marcar como revisado'}
                </Button>
                {!r.reviewedAt && <p className="text-xs text-muted-foreground">Al marcarlo como revisado, el cliente ya no puede cambiar sus respuestas.</p>}
              </>
            ) : (
              r.professionalNotes && <p className="whitespace-pre-line">{r.professionalNotes}</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
