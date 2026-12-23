import {
  ageAt,
  bmi,
  BMI_CATEGORY_LABELS,
  bmiCategory,
  type BmrFormula,
  BMR_FORMULAS,
  type LatestMetricValue,
  type MeasurementSession,
  measurementInputSchema,
  type MetricCategory,
  METRIC_CATEGORIES,
  type MetricDefinition,
  metricLabel,
  validateCustomFields,
} from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Activity, Calculator, CalendarClock, ChevronDown, Hand, HeartPulse, NotebookPen, Plus, Ruler, Scale } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { EmptyState } from '@/components/empty-state';
import { FormField } from '@/components/form-field';
import { celebrate } from '@/components/form/celebrate';
import { ChoiceChips } from '@/components/form/choices';
import { FormSheet, type SheetStep } from '@/components/form/form-sheet';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { CustomFieldInputs } from '@/features/clients/custom-field-inputs';
import { useCustomFieldsFor } from '@/features/records/queries';
import { api, fieldErrorsOf } from '@/lib/api';
import { formatDate, formatDateTime, formatNumber, fromLocalInput, toLocalInput } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { DeviceReportsCard } from './device-reports';
import { measurementKeys, useLatestMeasurements, useMeasurements, useMetricDefinitions, useMetricSeries } from './queries';
import { Loading } from '@/components/loading';

const MetricChart = lazy(() => import('./metric-chart'));

/** Orden de las categorías en el formulario. */
const FORM_CATEGORIES: MetricCategory[] = ['anthropometry', 'circumference', 'skinfold', 'body_composition', 'vital', 'diameter', 'biochemical', 'performance'];

interface ClientProfile {
  sex: 'female' | 'male' | null;
  birthDate: string | null;
}

type Saved = Pick<MeasurementSession, 'skipped' | 'usedFallbackHeight'>;

function useCatalog() {
  const defs = useMetricDefinitions();
  const byCode = useMemo(() => new Map((defs.data ?? []).map((d) => [d.code, d])), [defs.data]);
  return { defs, byCode };
}

const show = (def: MetricDefinition | undefined, value: number) => (def ? `${formatNumber(value, def.decimals)} ${def.unit}` : formatNumber(value));

/** Mediciones del cliente: resumen, evolución y sesiones anotadas. */
export function MeasurementsSection({ clientId, editable, profile }: { clientId: string; editable: boolean; profile: ClientProfile }) {
  const { defs, byCode } = useCatalog();
  const latest = useLatestMeasurements(clientId);
  const [creating, setCreating] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Mediciones</h2>
        {editable && (
          <Button
            onClick={() => {
              setSaved(null);
              setCreating(true);
            }}
          >
            <Plus className="size-4" aria-hidden />
            Nueva medición
          </Button>
        )}
      </div>
      {!profile.sex || !profile.birthDate ? (
        <Alert tone="info">Para calcular el gasto energético y el % de grasa hacen falta el sexo biológico y la fecha de nacimiento del cliente.</Alert>
      ) : null}
      {creating && (
        <MeasurementForm
          clientId={clientId}
          onDone={(result) => {
            setCreating(false);
            if (result) setSaved(result);
          }}
        />
      )}
      {saved && <SavedNotice saved={saved} byCode={byCode} onClose={() => setSaved(null)} />}
      {(defs.error || latest.error) && <Alert>{(defs.error ?? latest.error)!.message}</Alert>}
      {latest.isPending && <Loading />}
      {latest.isSuccess && latest.data.length === 0 && (
        <EmptyState icon={Ruler} title="Todavía no hay mediciones" description="Con la primera medición se calculan el IMC, el gasto energético y el % de grasa." />
      )}
      {latest.isSuccess && latest.data.length > 0 && (
        <>
          <LatestSummary latest={latest.data} byCode={byCode} profile={profile} />
          <EvolutionCard clientId={clientId} latest={latest.data} byCode={byCode} />
        </>
      )}
      <DeviceReportsCard clientId={clientId} editable={editable} byCode={byCode} />
      <History clientId={clientId} editable={editable} byCode={byCode} />
    </div>
  );
}

/** Qué se calculó con lo anotado y qué no, con la razón. */
function SavedNotice({ saved, byCode, onClose }: { saved: Saved; byCode: Map<string, MetricDefinition>; onClose: () => void }) {
  const skipped = saved.skipped ?? [];
  if (!skipped.length && !saved.usedFallbackHeight) return null;
  return (
    <Card>
      <CardContent className="space-y-2 pt-6 text-sm">
        <p className="font-medium">Medición guardada.</p>
        {saved.usedFallbackHeight && <p>Usamos la última talla anotada porque en esta medición no se midió.</p>}
        {skipped.length > 0 && (
          <ul className="list-disc space-y-1 pl-5">
            {skipped.map((s) => (
              <li key={s.code}>
                No se calculó {byCode.get(s.code)?.name ?? s.code}: {s.reason}
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={onClose}>
            Entendido
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function LatestSummary({ latest, byCode, profile }: { latest: LatestMetricValue[]; byCode: Map<string, MetricDefinition>; profile: ClientProfile }) {
  const get = (code: string) => latest.find((l) => l.code === code);
  const bmi = get('bmi');
  const fat = get('body_fat_pct_skinfolds') ?? get('body_fat_pct');
  const category = bmi ? bmiCategory(bmi.value, profile.birthDate ? ageAt(profile.birthDate, new Date(bmi.measuredAt)) : null) : null;
  const bmr = get('bmr');
  const tiles: Array<{ label: string; item?: LatestMetricValue; note?: string | null }> = [
    { label: 'Peso', item: get('weight') },
    { label: 'IMC', item: bmi, note: category ? BMI_CATEGORY_LABELS[category] : null },
    { label: '% de grasa', item: fat, note: fat?.code === 'body_fat_pct_skinfolds' ? 'Por pliegues' : fat ? 'Por equipo' : null },
    { label: 'Gasto basal', item: bmr, note: bmr?.formulaCode && bmr.formulaCode in BMR_FORMULAS ? BMR_FORMULAS[bmr.formulaCode as BmrFormula] : null },
    { label: 'Gasto total', item: get('tdee') },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {tiles.map(({ label, item, note }) => (
        <Card key={label}>
          <CardContent className="space-y-1 p-4">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="text-2xl font-semibold tabular-nums">{item ? show(byCode.get(item.code), item.value) : '—'}</p>
            {note && <p className="text-sm">{note}</p>}
            {item && <p className="text-xs text-muted-foreground">{formatDate(item.measuredAt)}</p>}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

const RANGES = [
  { key: 'all', label: 'Todo', months: null },
  { key: '12', label: 'Último año', months: 12 },
  { key: '6', label: 'Últimos 6 meses', months: 6 },
  { key: '3', label: 'Últimos 3 meses', months: 3 },
] as const;

function fromForRange(months: number | null): string | null {
  if (!months) return null;
  const d = new Date();
  d.setMonth(d.getMonth() - months);
  return d.toISOString().slice(0, 10);
}

function EvolutionCard({ clientId, latest, byCode }: { clientId: string; latest: LatestMetricValue[]; byCode: Map<string, MetricDefinition> }) {
  const options = latest.map((l) => byCode.get(l.code)).filter((d): d is MetricDefinition => !!d);
  const [code, setCode] = useState(() => (options.some((o) => o.code === 'weight') ? 'weight' : (options[0]?.code ?? '')));
  const [range, setRange] = useState<(typeof RANGES)[number]['key']>('all');
  const [asTable, setAsTable] = useState(false);
  const from = fromForRange(RANGES.find((r) => r.key === range)!.months);
  const series = useMetricSeries(clientId, code || null, from);
  const metric = byCode.get(code);

  return (
    <Card>
      <CardHeader className="space-y-3">
        <CardTitle className="text-base">Evolución</CardTitle>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <Select aria-label="Medida" value={code} onChange={(e) => setCode(e.target.value)}>
            {options.map((o) => (
              <option key={o.code} value={o.code}>
                {metricLabel(o)}
              </option>
            ))}
          </Select>
          <Select aria-label="Periodo" value={range} onChange={(e) => setRange(e.target.value as typeof range)}>
            {RANGES.map((r) => (
              <option key={r.key} value={r.key}>
                {r.label}
              </option>
            ))}
          </Select>
          <Button variant="outline" onClick={() => setAsTable((v) => !v)} aria-pressed={asTable}>
            {asTable ? 'Ver gráfico' : 'Ver tabla'}
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {series.error && <Alert>{series.error.message}</Alert>}
        {series.isPending && <Loading />}
        {series.data && metric && series.data.points.length === 0 && <p className="text-muted-foreground">No hay valores en este periodo.</p>}
        {series.data && metric && series.data.points.length > 0 && (
          <>
            {series.data.points.length === 1 && !asTable && (
              <p className="mb-2 text-sm text-muted-foreground">Con una sola medición todavía no hay evolución que mostrar.</p>
            )}
            {asTable ? (
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-sm">
                  <caption className="sr-only">Valores de {metric.name}</caption>
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-2 font-normal">Fecha</th>
                      <th className="py-2 text-right font-normal">{metric.unit}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...series.data.points].reverse().map((p) => (
                      <tr key={p.measuredAt} className="border-b last:border-0">
                        <td className="py-2">{formatDate(p.measuredAt)}</td>
                        <td className="py-2 text-right tabular-nums">{formatNumber(p.value, metric.decimals)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Suspense fallback={<div className="h-64" />}>
                <MetricChart series={series.data} metric={metric} />
              </Suspense>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function History({ clientId, editable, byCode }: { clientId: string; editable: boolean; byCode: Map<string, MetricDefinition> }) {
  const list = useMeasurements(clientId);
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  if (list.error) return <Alert>{list.error.message}</Alert>;
  if (!items.length) return null;
  return (
    <div className="space-y-3">
      <h3 className="font-semibold">Mediciones anotadas</h3>
      {items.map((s) => (
        <SessionCard key={s.id} clientId={clientId} session={s} editable={editable} byCode={byCode} />
      ))}
      {list.hasNextPage && (
        <Button variant="outline" className="w-full" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
          {list.isFetchingNextPage ? 'Cargando…' : 'Ver mediciones anteriores'}
        </Button>
      )}
    </div>
  );
}

function SessionCard({
  clientId,
  session: s,
  editable,
  byCode,
}: {
  clientId: string;
  session: MeasurementSession;
  editable: boolean;
  byCode: Map<string, MetricDefinition>;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const weight = s.values.find((v) => v.code === 'weight');
  const groups = FORM_CATEGORIES.concat('energy')
    .map((cat) => ({ cat, values: s.values.filter((v) => byCode.get(v.code)?.category === cat) }))
    .filter((g) => g.values.length);

  return (
    <>
    {editing && (
      <MeasurementForm
        clientId={clientId}
        session={s}
        onDone={(result) => {
          setEditing(false);
          if (result) setSaved(result);
        }}
      />
    )}
    <Card>
      <CardHeader className="pb-3">
        <button type="button" className="flex w-full flex-wrap items-center gap-2 text-left" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <CardTitle className="text-base">{formatDateTime(s.measuredAt)}</CardTitle>
          {weight && <Badge tone="primary">{show(byCode.get('weight'), weight.value)}</Badge>}
          <span className="text-sm text-muted-foreground">
            {s.values.filter((v) => !v.isCalculated).length} medidas{s.source === 'device_report' ? ' · InBody' : ''}{s.professionalName ? ` · ${s.professionalName}` : ''}
          </span>
          <span className="ml-auto text-sm text-primary">{open ? 'Ocultar' : 'Ver'}</span>
        </button>
      </CardHeader>
      {open && (
        <CardContent className="space-y-4">
          {saved && <SavedNotice saved={saved} byCode={byCode} onClose={() => setSaved(null)} />}
          {groups.map((g) => (
            <div key={g.cat}>
              <p className="mb-1 text-sm font-medium">{METRIC_CATEGORIES[g.cat]}</p>
              <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                {g.values.map((v) => (
                  <div key={v.code} className="flex justify-between gap-2 border-b py-1 last:border-0">
                    <dt className="text-muted-foreground">
                      {byCode.get(v.code)?.name ?? v.code}
                      {v.isCalculated && <span className="sr-only"> (calculado)</span>}
                    </dt>
                    <dd className="tabular-nums">{show(byCode.get(v.code), v.value)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
          {s.bmrFormula && (
            <p className="text-xs text-muted-foreground">
              Gasto basal con {BMR_FORMULAS[s.bmrFormula]}. Fórmulas versión {s.formulaSetVersion}.
            </p>
          )}
          {s.notes && <p className="whitespace-pre-line text-sm">{s.notes}</p>}
          {editable && (
            <div className="flex justify-end">
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                Corregir
              </Button>
            </div>
          )}
        </CardContent>
      )}
    </Card>
    </>
  );
}

function MeasurementForm({ clientId, session, onDone }: { clientId: string; session?: MeasurementSession; onDone: (saved?: Saved) => void }) {
  const qc = useQueryClient();
  const { defs } = useCatalog();
  const fields = useCustomFieldsFor('measurement_session');
  const [measuredAt, setMeasuredAt] = useState(toLocalInput(session ? new Date(session.measuredAt) : new Date()));
  const [bmrFormula, setBmrFormula] = useState<BmrFormula>(session?.bmrFormula ?? 'mifflin_st_jeor');
  const [notes, setNotes] = useState(session?.notes ?? '');
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries((session?.values ?? []).filter((v) => !v.isCalculated).map((v) => [v.code, String(v.value).replace('.', ',')])),
  );
  const [customFields, setCustomFields] = useState<Record<string, unknown>>(() => ({ ...(session?.customFields ?? {}) }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const measured = (defs.data ?? []).filter((d) => !d.isCalculated);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      session
        ? api<MeasurementSession>(`/clients/${clientId}/measurements/${session.id}`, { method: 'PATCH', body })
        : api<MeasurementSession>(`/clients/${clientId}/measurements`, { method: 'POST', body }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: measurementKeys.all(clientId) });
      celebrate({ title: session ? 'Medición corregida' : 'Medición guardada', description: 'Los cálculos ya están listos.' });
      onDone({ skipped: res.skipped, usedFallbackHeight: res.usedFallbackHeight });
    },
  });
  const all = { ...fieldErrorsOf(save.error), ...errors };

  function submit(e: React.FormEvent) {
    e.preventDefault();
    // Se mandan todas las medidas: las vacías quitan un valor anotado antes.
    const body = {
      measuredAt: fromLocalInput(measuredAt),
      notes,
      bmrFormula,
      values: Object.fromEntries(measured.map((d) => [d.code, values[d.code] ?? ''])),
      customFields,
    };
    const parsed = measurementInputSchema.safeParse(body);
    const next: Record<string, string> = parsed.success ? {} : zodFieldErrors(parsed.error);
    if (parsed.success) {
      const given = Object.entries(parsed.data.values).filter(([, v]) => v !== undefined);
      if (!given.length) next.values = 'Anotá al menos una medida.';
      for (const [code, v] of given) {
        const d = measured.find((m) => m.code === code)!;
        if (d.minValue !== null && v! < d.minValue) next[`values.${code}`] = `Debe ser al menos ${d.minValue} ${d.unit}.`;
        else if (d.maxValue !== null && v! > d.maxValue) next[`values.${code}`] = `Debe ser como máximo ${d.maxValue} ${d.unit}.`;
      }
    }
    const custom = validateCustomFields(fields.data ?? [], customFields, { partial: false });
    if (!custom.ok) for (const [k, m] of Object.entries(custom.errors)) next[`customFields.${k}`] = m;
    setErrors(next);
    if (parsed.success && custom.ok && Object.keys(next).length === 0) save.mutate(parsed.data);
  }

  const fieldsOf = (cat: MetricCategory) => {
    const list = measured.filter((d) => d.category === cat);
    if (!list.length) return null;
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {list.map((d) => (
          <FormField key={d.code} id={`med-${d.code}`} label={metricLabel(d)} error={all[`values.${d.code}`]}>
            <Input
              id={`med-${d.code}`}
              inputMode="decimal"
              autoComplete="off"
              value={values[d.code] ?? ''}
              aria-invalid={!!all[`values.${d.code}`]}
              onChange={(e) => setValues((v) => ({ ...v, [d.code]: e.target.value }))}
            />
          </FormField>
        ))}
      </div>
    );
  };
  const filledIn = (cats: MetricCategory[]) => measured.some((d) => cats.includes(d.category) && values[d.code]?.trim());
  const errorIn = (cats: MetricCategory[]) => measured.some((d) => cats.includes(d.category) && all[`values.${d.code}`]);
  const num = (code: string) => Number((values[code] ?? '').replace(',', '.'));
  const liveBmi = num('weight') > 0 && num('height') > 0 ? bmi(num('weight'), num('height')) : null;

  const more: MetricCategory[] = ['body_composition', 'vital', 'diameter', 'biochemical', 'performance'];
  const steps: SheetStep[] = [
    {
      key: 'when',
      title: 'Cuándo',
      icon: CalendarClock,
      done: !!measuredAt,
      hasError: !!(all.measuredAt || all.bmrFormula),
      content: (
        <>
          <FormField id="med-measuredAt" label="Fecha y hora" error={all.measuredAt}>
            <Input id="med-measuredAt" type="datetime-local" value={measuredAt} aria-invalid={!!all.measuredAt} onChange={(e) => setMeasuredAt(e.target.value)} />
          </FormField>
          <FormField id="med-bmrFormula" label="Fórmula del gasto basal" group error={all.bmrFormula}>
            <ChoiceChips<BmrFormula>
              name="med-bmrFormula"
              options={(Object.keys(BMR_FORMULAS) as BmrFormula[]).map((k) => ({ value: k, label: BMR_FORMULAS[k] }))}
              value={bmrFormula}
              onChange={(x) => x && setBmrFormula(x)}
            />
          </FormField>
          <div className="flex gap-3 rounded-xl bg-secondary/70 p-3 text-sm text-secondary-foreground">
            <Calculator aria-hidden className="mt-0.5 size-4 shrink-0" />
            <p>Anotá solo lo que mediste. El IMC, el gasto energético, el % de grasa por pliegues y los índices se calculan solos al guardar.</p>
          </div>
        </>
      ),
    },
    {
      key: 'anthropometry',
      title: METRIC_CATEGORIES.anthropometry,
      icon: Scale,
      done: filledIn(['anthropometry']),
      hasError: errorIn(['anthropometry']),
      content: (
        <>
          {fieldsOf('anthropometry')}
          {liveBmi && Number.isFinite(liveBmi) && (
            <div className="animate-pop flex items-center gap-3 rounded-xl border bg-card p-3">
              <span className="grid size-10 place-items-center rounded-lg bg-accent-soft text-accent-soft-foreground">
                <Activity aria-hidden className="size-5" />
              </span>
              <div>
                <p className="text-xs text-muted-foreground">IMC con lo anotado</p>
                <p className="text-lg font-bold tabular-nums">{formatNumber(liveBmi, 1)}</p>
              </div>
            </div>
          )}
        </>
      ),
    },
    {
      key: 'circumference',
      title: METRIC_CATEGORIES.circumference,
      icon: Ruler,
      done: filledIn(['circumference']),
      hasError: errorIn(['circumference']),
      content: fieldsOf('circumference'),
    },
    {
      key: 'skinfold',
      title: METRIC_CATEGORIES.skinfold,
      icon: Hand,
      done: filledIn(['skinfold']),
      hasError: errorIn(['skinfold']),
      content: (
        <>
          <p className="text-sm text-muted-foreground">Con los pliegues se calcula el % de grasa. Se usan los que pide cada fórmula.</p>
          {fieldsOf('skinfold')}
        </>
      ),
    },
    {
      key: 'more',
      title: 'Más medidas',
      icon: HeartPulse,
      done: filledIn(more),
      hasError: errorIn(more),
      content: (
        <>
          {more.map((cat) => {
            const f = fieldsOf(cat);
            if (!f) return null;
            return (
              <details key={cat} open={filledIn([cat]) || errorIn([cat])} className="group rounded-xl border bg-card">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold">
                  {METRIC_CATEGORIES[cat]}
                  <ChevronDown aria-hidden className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <div className="border-t p-4">{f}</div>
              </details>
            );
          })}
        </>
      ),
    },
    {
      key: 'notes',
      title: 'Notas',
      icon: NotebookPen,
      done: !!notes.trim(),
      hasError: !!all.notes || Object.keys(all).some((k) => k.startsWith('customFields.')),
      content: (
        <>
          <FormField id="med-notes" label="Notas" error={all.notes}>
            <Textarea id="med-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
          <CustomFieldInputs definitions={fields.data ?? []} values={customFields} errors={all} onChange={(key, value) => setCustomFields((v) => ({ ...v, [key]: value }))} />
        </>
      ),
    },
  ];

  return (
    <FormSheet
      onClose={() => onDone()}
      onSubmit={submit}
      icon={Ruler}
      tone="bg-warning-soft text-warning-soft-foreground"
      eyebrow="Mediciones"
      title={session ? 'Corregir medición' : 'Nueva medición'}
      description="Andá por partes; las que no mediste se dejan en blanco."
      steps={defs.isPending ? undefined : steps}
      pending={save.isPending || defs.isPending}
      error={save.error?.message ?? all.values ?? null}
      wide
    >
      <Loading />
    </FormSheet>
  );
}
