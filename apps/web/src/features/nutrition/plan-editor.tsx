import {
  ALLERGENS,
  type Allergen,
  exchangeNutrition,
  type Food,
  FOOD_GROUP_CODES,
  FOOD_GROUP_LABELS,
  type FoodGroupCode,
  type ItemUnit,
  itemGrams,
  itemNutrition,
  macroDistribution,
  type MealPlan,
  type MealPlanContent,
  mealPlanContentSchema,
  MEAL_TYPES,
  type MealType,
  type Nutrients,
  PLAN_TYPES,
  type PlanType,
  sumNutrients,
  WEEKDAY_BITS,
} from '@sn/shared';
import { useMemo, useRef, useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { fieldErrorsOf } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { NutrientsLine, WarningsAlert } from './plan-view';
import { useDebounced, useFoodGroups, useFoodSearch, useFoodsByIds } from './queries';

// -----------------------------------------------------------------------------
// Borrador en pantalla
// -----------------------------------------------------------------------------

interface ItemDraft {
  key: string;
  foodId: string | null;
  portionId: string | null;
  description: string;
  quantity: string;
  unit: ItemUnit | '';
}
interface OptionDraft {
  key: string;
  label: string;
  notes: string;
  items: ItemDraft[];
}
interface MealDraft {
  key: string;
  mealType: MealType;
  name: string;
  scheduledTime: string;
  daysOfWeek: number;
  exchanges: Partial<Record<FoodGroupCode, string>>;
  instructions: string;
  options: OptionDraft[];
}
interface SupplementDraft {
  key: string;
  name: string;
  dose: string;
  timingNote: string;
  scheduledTime: string;
  daysOfWeek: number;
}
interface Draft {
  title: string;
  planType: PlanType;
  validFrom: string;
  validTo: string;
  energyKcal: string;
  proteinG: string;
  carbsG: string;
  fatG: string;
  waterGoalMl: string;
  notes: string;
  meals: MealDraft[];
  supplements: SupplementDraft[];
}

let seq = 0;
const newKey = () => `k${++seq}`;
const str = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','));
const num = (s: string): number | null => {
  const t = s.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};

function draftOf(plan: MealPlan): Draft {
  return {
    title: plan.title,
    planType: plan.planType,
    validFrom: plan.validFrom ?? '',
    validTo: plan.validTo ?? '',
    energyKcal: str(plan.energyKcal),
    proteinG: str(plan.proteinG),
    carbsG: str(plan.carbsG),
    fatG: str(plan.fatG),
    waterGoalMl: str(plan.waterGoalMl),
    notes: plan.notes ?? '',
    meals: plan.meals.map((m) => ({
      key: newKey(),
      mealType: m.mealType,
      name: m.name,
      scheduledTime: m.scheduledTime ?? '',
      daysOfWeek: m.daysOfWeek,
      exchanges: Object.fromEntries(Object.entries(m.exchanges).map(([k, v]) => [k, str(v)])),
      instructions: m.instructions ?? '',
      options: m.options.map((o) => ({
        key: newKey(),
        label: o.label,
        notes: o.notes ?? '',
        items: o.items.map((i) => ({
          key: newKey(),
          foodId: i.foodId,
          portionId: i.portionId,
          description: i.description ?? '',
          quantity: str(i.quantity),
          unit: i.unit ?? '',
        })),
      })),
    })),
    supplements: plan.supplements.map((s) => ({
      key: newKey(),
      name: s.name,
      dose: s.dose ?? '',
      timingNote: s.timingNote ?? '',
      scheduledTime: s.scheduledTime ?? '',
      daysOfWeek: s.daysOfWeek,
    })),
  };
}

/** Lo que se manda a la API. Los textos vacíos viajan como null y el esquema los revisa. */
function contentOf(d: Draft, withDates: boolean): unknown {
  return {
    title: d.title,
    planType: d.planType,
    validFrom: withDates ? d.validFrom : null,
    validTo: withDates ? d.validTo : null,
    energyKcal: d.energyKcal,
    proteinG: d.proteinG,
    carbsG: d.carbsG,
    fatG: d.fatG,
    waterGoalMl: d.waterGoalMl,
    notes: d.notes,
    meals: d.meals.map((m) => ({
      mealType: m.mealType,
      name: m.name,
      scheduledTime: m.scheduledTime,
      daysOfWeek: m.daysOfWeek,
      exchanges: Object.fromEntries(
        Object.entries(m.exchanges)
          .map(([k, v]) => [k, num(v ?? '')])
          .filter(([, v]) => v !== null),
      ),
      instructions: m.instructions,
      options: m.options.map((o) => ({
        label: o.label,
        notes: o.notes,
        items: o.items.map((i) => ({
          foodId: i.foodId,
          portionId: i.unit === 'portion' ? i.portionId : null,
          description: i.description,
          quantity: i.quantity,
          unit: i.unit || null,
        })),
      })),
    })),
    supplements: d.supplements.map((s) => ({ name: s.name, dose: s.dose, timingNote: s.timingNote, scheduledTime: s.scheduledTime, daysOfWeek: s.daysOfWeek })),
  };
}

function newMeal(type: MealType): MealDraft {
  return {
    key: newKey(),
    mealType: type,
    name: MEAL_TYPES[type].label,
    scheduledTime: MEAL_TYPES[type].time ?? '',
    daysOfWeek: 127,
    exchanges: {},
    instructions: '',
    options: [{ key: newKey(), label: 'Opción 1', notes: '', items: [] }],
  };
}

/** Aporte de una línea con el alimento que hay en pantalla. */
function lineNutrients(i: ItemDraft, foods: ReadonlyMap<string, Food>): { grams: number | null; n: Nutrients | null } {
  if (!i.foodId) return { grams: null, n: null };
  const food = foods.get(i.foodId);
  if (!food) return { grams: null, n: null };
  const q = num(i.quantity);
  const portion = i.unit === 'portion' ? food.portions.find((p) => p.id === i.portionId) : undefined;
  const grams = itemGrams(q != null && !Number.isNaN(q) ? q : null, i.unit || null, portion?.grams);
  return { grams, n: grams != null ? itemNutrition(food, grams) : null };
}

// -----------------------------------------------------------------------------
// Editor
// -----------------------------------------------------------------------------

export interface PlanEditorProps {
  plan: MealPlan;
  /** Las plantillas no llevan fechas ni avisos del cliente. */
  kind: 'client' | 'template';
  onSave: (content: MealPlanContent) => Promise<MealPlan>;
  onClose: () => void;
  /** Códigos de alergias e intolerancias activas del cliente. */
  alertCodes?: readonly string[];
  /** Gasto energético total de la última medición, como referencia para la meta. */
  referenceKcal?: number | null;
}

export function PlanEditor({ plan, kind, onSave, onClose, alertCodes = [], referenceKcal }: PlanEditorProps) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(plan));
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [warnings, setWarnings] = useState(plan.warnings);
  const [picked, setPicked] = useState<Map<string, Food>>(new Map());
  const initialIds = useRef(plan.meals.flatMap((m) => m.options.flatMap((o) => o.items.map((i) => i.foodId).filter((x): x is string => !!x)))).current;
  const known = useFoodsByIds(initialIds);
  const groups = useFoodGroups();
  const foods = useMemo(() => {
    const m = new Map<string, Food>((known.data ?? []).map((f) => [f.id, f]));
    for (const [id, f] of picked) m.set(id, f);
    return m;
  }, [known.data, picked]);
  const groupValues = useMemo(() => new Map((groups.data ?? []).map((g) => [g.code, g])), [groups.data]);
  const alerts = useMemo(() => new Set(alertCodes), [alertCodes]);

  const update = (fn: (d: Draft) => Draft) => {
    setDraft(fn);
    setDirty(true);
    setMessage(null);
  };
  const setField = <K extends keyof Draft>(k: K, v: Draft[K]) => update((d) => ({ ...d, [k]: v }));
  const setMeal = (key: string, fn: (m: MealDraft) => MealDraft) => update((d) => ({ ...d, meals: d.meals.map((m) => (m.key === key ? fn(m) : m)) }));
  const remember = (f: Food) => setPicked((p) => new Map(p).set(f.id, f));

  const mealExchangeTotals = (m: MealDraft) => {
    const ex: Record<string, number> = {};
    for (const [k, v] of Object.entries(m.exchanges)) {
      const n = num(v ?? '');
      if (n != null && !Number.isNaN(n)) ex[k] = n;
    }
    return exchangeNutrition(ex, groupValues);
  };
  const optionTotals = (o: OptionDraft) => sumNutrients(o.items.map((i) => lineNutrients(i, foods).n));
  const dayExchanges = sumNutrients(draft.meals.map(mealExchangeTotals));
  const dayFirstOptions = sumNutrients(draft.meals.map((m) => (m.options[0] ? optionTotals(m.options[0]) : null)));

  const save = async () => {
    const parsed = mealPlanContentSchema.safeParse(contentOf(draft, kind === 'client'));
    if (!parsed.success) {
      const errs = zodFieldErrors(parsed.error);
      for (const k of Object.keys(errs)) if (k.includes('.exchanges.')) errs[k] = 'Escribí un número entre 0 y 30.';
      setErrors(errs);
      setMessage({ tone: 'error', text: 'Revisá los datos marcados.' });
      return;
    }
    setSaving(true);
    try {
      const saved = await onSave(parsed.data);
      setErrors({});
      setDirty(false);
      setWarnings(saved.warnings);
      setMessage({ tone: 'info', text: 'Cambios guardados.' });
    } catch (err) {
      setErrors(fieldErrorsOf(err));
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'No se pudo guardar.' });
    } finally {
      setSaving(false);
    }
  };

  const close = () => {
    if (dirty && !window.confirm('Tenés cambios sin guardar. ¿Cerrar de todos modos?')) return;
    onClose();
  };

  const [addType, setAddType] = useState<MealType>('breakfast');
  const showExchanges = draft.planType !== 'menu';
  const showMenu = draft.planType !== 'exchanges';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{kind === 'template' ? 'Editar plantilla' : 'Editar borrador'}</h2>
        <div className="flex gap-2">
          <Button variant="outline" onClick={close}>
            Cerrar
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar'}
          </Button>
        </div>
      </div>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {dirty && !message && <p className="text-sm text-muted-foreground">Hay cambios sin guardar.</p>}
      {errors.meals && <Alert>{errors.meals}</Alert>}
      {kind === 'client' && <WarningsAlert warnings={dirty ? [] : warnings} />}

      <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Datos del plan</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <FormField id="plan-title" label="Nombre" error={errors.title}>
                <Input id="plan-title" value={draft.title} onChange={(e) => setField('title', e.target.value)} aria-invalid={!!errors.title} />
              </FormField>
              <FormField id="plan-type" label="Tipo de plan">
                <Select id="plan-type" value={draft.planType} onChange={(e) => setField('planType', e.target.value as PlanType)}>
                  {Object.entries(PLAN_TYPES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </FormField>
              {kind === 'client' && (
                <>
                  <FormField id="plan-from" label="Vigente desde (opcional)" error={errors.validFrom}>
                    <Input id="plan-from" type="date" value={draft.validFrom} onChange={(e) => setField('validFrom', e.target.value)} />
                  </FormField>
                  <FormField id="plan-to" label="Hasta (opcional)" error={errors.validTo}>
                    <Input id="plan-to" type="date" value={draft.validTo} onChange={(e) => setField('validTo', e.target.value)} />
                  </FormField>
                </>
              )}
              <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:grid-cols-5">
                <NumberField
                  id="plan-kcal"
                  label="Energía (kcal)"
                  value={draft.energyKcal}
                  error={errors.energyKcal}
                  onChange={(v) => setField('energyKcal', v)}
                />
                <NumberField id="plan-prot" label="Proteína (g)" value={draft.proteinG} error={errors.proteinG} onChange={(v) => setField('proteinG', v)} />
                <NumberField id="plan-carb" label="Carbohidratos (g)" value={draft.carbsG} error={errors.carbsG} onChange={(v) => setField('carbsG', v)} />
                <NumberField id="plan-fat" label="Grasa (g)" value={draft.fatG} error={errors.fatG} onChange={(v) => setField('fatG', v)} />
                <NumberField
                  id="plan-water"
                  label="Agua (ml)"
                  value={draft.waterGoalMl}
                  error={errors.waterGoalMl}
                  onChange={(v) => setField('waterGoalMl', v)}
                />
              </div>
              {referenceKcal != null && (
                <p className="text-sm text-muted-foreground sm:col-span-2">
                  Gasto energético total de la última medición: {formatNumber(referenceKcal, 0)} kcal.{' '}
                  {!draft.energyKcal && (
                    <button type="button" className="text-primary underline" onClick={() => setField('energyKcal', String(Math.round(referenceKcal)))}>
                      Usarlo como meta
                    </button>
                  )}
                </p>
              )}
              <div className="sm:col-span-2">
                <FormField id="plan-notes" label="Indicaciones generales" error={errors.notes}>
                  <Textarea id="plan-notes" rows={3} value={draft.notes} onChange={(e) => setField('notes', e.target.value)} />
                </FormField>
              </div>
            </CardContent>
          </Card>

          {draft.meals.map((m, mi) => (
            <MealEditor
              key={m.key}
              meal={m}
              index={mi}
              count={draft.meals.length}
              errors={errors}
              foods={foods}
              alerts={alerts}
              showExchanges={showExchanges}
              showMenu={showMenu}
              exchangeTotals={mealExchangeTotals(m)}
              optionTotals={optionTotals}
              onChange={(fn) => setMeal(m.key, fn)}
              onRemove={() => update((d) => ({ ...d, meals: d.meals.filter((x) => x.key !== m.key) }))}
              onMove={(dir) =>
                update((d) => {
                  const meals = [...d.meals];
                  const j = mi + dir;
                  if (j < 0 || j >= meals.length) return d;
                  [meals[mi], meals[j]] = [meals[j]!, meals[mi]!];
                  return { ...d, meals };
                })
              }
              onPickFood={remember}
            />
          ))}

          <div className="flex flex-wrap items-end gap-2">
            <div className="w-60">
              <FormField id="add-meal" label="Agregar tiempo de comida">
                <Select id="add-meal" value={addType} onChange={(e) => setAddType(e.target.value as MealType)}>
                  {Object.entries(MEAL_TYPES).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>
            <Button variant="outline" onClick={() => update((d) => ({ ...d, meals: [...d.meals, newMeal(addType)] }))}>
              Agregar
            </Button>
          </div>

          <SupplementsEditor items={draft.supplements} errors={errors} onChange={(supplements) => update((d) => ({ ...d, supplements }))} />
        </div>

        <aside className="lg:sticky lg:top-4 lg:self-start">
          <TotalsPanel draft={draft} exchanges={dayExchanges} firstOptions={dayFirstOptions} />
        </aside>
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={close}>
          Cerrar
        </Button>
        <Button onClick={save} disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar'}
        </Button>
      </div>
    </div>
  );
}

function NumberField({ id, label, value, error, onChange }: { id: string; label: string; value: string; error?: string; onChange: (v: string) => void }) {
  return (
    <FormField id={id} label={label} error={error}>
      <Input id={id} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} />
    </FormField>
  );
}

// -----------------------------------------------------------------------------
// Totales
// -----------------------------------------------------------------------------

function Compare({ label, target, value, unit }: { label: string; target: string; value: number; unit: string }) {
  const t = num(target);
  const diff = t != null && !Number.isNaN(t) && t > 0 ? Math.round(((value - t) / t) * 100) : null;
  return (
    <div className="flex items-baseline justify-between gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span>
        {formatNumber(value, unit === 'kcal' ? 0 : 1)} {unit}
        {diff != null && (
          <span className={cn('ml-1 text-xs', Math.abs(diff) > 10 ? 'text-destructive' : 'text-muted-foreground')}>
            ({diff > 0 ? '+' : ''}
            {diff} %)
          </span>
        )}
      </span>
    </div>
  );
}

function TotalsPanel({ draft, exchanges, firstOptions }: { draft: Draft; exchanges: Nutrients; firstOptions: Nutrients }) {
  const blocks: Array<{ title: string; n: Nutrients }> = [];
  if (draft.planType !== 'menu') blocks.push({ title: 'Por intercambios', n: exchanges });
  if (draft.planType !== 'exchanges') blocks.push({ title: 'Primera opción de cada tiempo', n: firstOptions });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Total del día</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {blocks.map(({ title, n }) => {
          const dist = macroDistribution(n);
          return (
            <div key={title} className="space-y-1">
              <p className="text-sm font-medium">{title}</p>
              <Compare label="Energía" target={draft.energyKcal} value={n.energyKcal} unit="kcal" />
              <Compare label="Proteína" target={draft.proteinG} value={n.proteinG} unit="g" />
              <Compare label="Carbohidratos" target={draft.carbsG} value={n.carbsG} unit="g" />
              <Compare label="Grasa" target={draft.fatG} value={n.fatG} unit="g" />
              {dist && (
                <p className="text-xs text-muted-foreground">
                  Proteína {dist.protein} %, carbohidratos {dist.carbs} %, grasa {dist.fat} %
                </p>
              )}
            </div>
          );
        })}
        <p className="text-xs text-muted-foreground">El porcentaje compara con la meta del plan. Se marca cuando se aleja más de 10 %.</p>
      </CardContent>
    </Card>
  );
}

// -----------------------------------------------------------------------------
// Tiempos de comida
// -----------------------------------------------------------------------------

function DaysPicker({ id, value, onChange }: { id: string; value: number; onChange: (v: number) => void }) {
  const names = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  return (
    <fieldset id={id} className="flex flex-wrap gap-1">
      <legend className="sr-only">Días</legend>
      {WEEKDAY_BITS.map((bit, i) => {
        const on = (value & bit) !== 0;
        return (
          <button
            key={bit}
            type="button"
            aria-pressed={on}
            title={names[i]}
            onClick={() => onChange(on ? value & ~bit : value | bit)}
            className={cn('size-9 rounded-md border text-sm', on ? 'border-primary bg-primary text-primary-foreground' : 'bg-card text-muted-foreground')}
          >
            {['L', 'K', 'M', 'J', 'V', 'S', 'D'][i]}
          </button>
        );
      })}
    </fieldset>
  );
}

interface MealEditorProps {
  meal: MealDraft;
  index: number;
  count: number;
  errors: Record<string, string>;
  foods: ReadonlyMap<string, Food>;
  alerts: ReadonlySet<string>;
  showExchanges: boolean;
  showMenu: boolean;
  exchangeTotals: Nutrients;
  optionTotals: (o: OptionDraft) => Nutrients;
  onChange: (fn: (m: MealDraft) => MealDraft) => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
  onPickFood: (f: Food) => void;
}

function MealEditor({
  meal: m,
  index: mi,
  count,
  errors,
  foods,
  alerts,
  showExchanges,
  showMenu,
  exchangeTotals,
  optionTotals,
  onChange,
  onRemove,
  onMove,
  onPickFood,
}: MealEditorProps) {
  const p = `meals.${mi}`;
  const setOption = (key: string, fn: (o: OptionDraft) => OptionDraft) =>
    onChange((x) => ({ ...x, options: x.options.map((o) => (o.key === key ? fn(o) : o)) }));
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>{m.name || MEAL_TYPES[m.mealType].label}</CardTitle>
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" onClick={() => onMove(-1)} disabled={mi === 0} aria-label="Subir">
            ↑
          </Button>
          <Button variant="ghost" size="sm" onClick={() => onMove(1)} disabled={mi === count - 1} aria-label="Bajar">
            ↓
          </Button>
          <Button variant="ghost" size="sm" onClick={() => window.confirm(`¿Quitar ${m.name || 'este tiempo de comida'}?`) && onRemove()}>
            Quitar
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
          <FormField id={`${p}-name`} label="Nombre" error={errors[`${p}.name`]}>
            <Input id={`${p}-name`} value={m.name} onChange={(e) => onChange((x) => ({ ...x, name: e.target.value }))} />
          </FormField>
          <FormField id={`${p}-time`} label="Hora" error={errors[`${p}.scheduledTime`]}>
            <Input id={`${p}-time`} type="time" value={m.scheduledTime} onChange={(e) => onChange((x) => ({ ...x, scheduledTime: e.target.value }))} />
          </FormField>
        </div>
        <FormField id={`${p}-days`} label="Días" error={errors[`${p}.daysOfWeek`]}>
          <DaysPicker id={`${p}-days`} value={m.daysOfWeek} onChange={(v) => onChange((x) => ({ ...x, daysOfWeek: v }))} />
        </FormField>

        {showExchanges && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Intercambios (porciones por grupo)</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {FOOD_GROUP_CODES.map((code) => (
                <FormField key={code} id={`${p}-ex-${code}`} label={FOOD_GROUP_LABELS[code]} error={errors[`${p}.exchanges.${code}`]}>
                  <Input
                    id={`${p}-ex-${code}`}
                    inputMode="decimal"
                    value={m.exchanges[code] ?? ''}
                    onChange={(e) => onChange((x) => ({ ...x, exchanges: { ...x.exchanges, [code]: e.target.value } }))}
                  />
                </FormField>
              ))}
            </div>
            {exchangeTotals.energyKcal > 0 && (
              <p className="text-xs text-muted-foreground">
                Aporte de los intercambios: <NutrientsLine n={exchangeTotals} />
              </p>
            )}
          </div>
        )}

        <FormField id={`${p}-instr`} label="Indicaciones de este tiempo" error={errors[`${p}.instructions`]}>
          <Textarea id={`${p}-instr`} rows={2} value={m.instructions} onChange={(e) => onChange((x) => ({ ...x, instructions: e.target.value }))} />
        </FormField>

        {showMenu && (
          <div className="space-y-3">
            {m.options.map((o, oi) => (
              <OptionEditor
                key={o.key}
                option={o}
                prefix={`${p}.options.${oi}`}
                errors={errors}
                foods={foods}
                alerts={alerts}
                totals={optionTotals(o)}
                onChange={(fn) => setOption(o.key, fn)}
                onRemove={() => onChange((x) => ({ ...x, options: x.options.filter((y) => y.key !== o.key) }))}
                onPickFood={onPickFood}
              />
            ))}
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                onChange((x) => ({ ...x, options: [...x.options, { key: newKey(), label: `Opción ${x.options.length + 1}`, notes: '', items: [] }] }))
              }
            >
              Agregar opción
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

interface OptionEditorProps {
  option: OptionDraft;
  prefix: string;
  errors: Record<string, string>;
  foods: ReadonlyMap<string, Food>;
  alerts: ReadonlySet<string>;
  totals: Nutrients;
  onChange: (fn: (o: OptionDraft) => OptionDraft) => void;
  onRemove: () => void;
  onPickFood: (f: Food) => void;
}

function OptionEditor({ option: o, prefix, errors, foods, alerts, totals, onChange, onRemove, onPickFood }: OptionEditorProps) {
  const setItem = (key: string, fn: (i: ItemDraft) => ItemDraft) => onChange((x) => ({ ...x, items: x.items.map((i) => (i.key === key ? fn(i) : i)) }));
  const addFood = (f: Food) => {
    onPickFood(f);
    const portion = f.portions.find((x) => x.isDefault) ?? f.portions[0];
    onChange((x) => ({
      ...x,
      items: [
        ...x.items,
        portion
          ? { key: newKey(), foodId: f.id, portionId: portion.id, description: '', quantity: '1', unit: 'portion' }
          : { key: newKey(), foodId: f.id, portionId: null, description: '', quantity: '100', unit: 'g' },
      ],
    }));
  };
  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-40 flex-1">
          <FormField id={`${prefix}-label`} label="Opción" error={errors[`${prefix}.label`]}>
            <Input id={`${prefix}-label`} value={o.label} onChange={(e) => onChange((x) => ({ ...x, label: e.target.value }))} />
          </FormField>
        </div>
        <Button variant="ghost" size="sm" onClick={onRemove}>
          Quitar opción
        </Button>
      </div>

      {o.items.length > 0 && (
        <ul className="space-y-2">
          {o.items.map((i, ii) => (
            <ItemRow
              key={i.key}
              item={i}
              prefix={`${prefix}.items.${ii}`}
              errors={errors}
              food={i.foodId ? foods.get(i.foodId) : undefined}
              alerts={alerts}
              nutrients={lineNutrients(i, foods)}
              onChange={(fn) => setItem(i.key, fn)}
              onRemove={() => onChange((x) => ({ ...x, items: x.items.filter((y) => y.key !== i.key) }))}
            />
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-56 flex-1">
          <FoodPicker id={`${prefix}-add`} onPick={addFood} />
        </div>
        <Button
          variant="outline"
          size="sm"
          className="mt-1"
          onClick={() =>
            onChange((x) => ({ ...x, items: [...x.items, { key: newKey(), foodId: null, portionId: null, description: '', quantity: '', unit: '' }] }))
          }
        >
          Agregar texto libre
        </Button>
      </div>

      <FormField id={`${prefix}-notes`} label="Notas de la opción (opcional)" error={errors[`${prefix}.notes`]}>
        <Input id={`${prefix}-notes`} value={o.notes} onChange={(e) => onChange((x) => ({ ...x, notes: e.target.value }))} />
      </FormField>
      {totals.energyKcal > 0 && (
        <p className="text-xs text-muted-foreground">
          Total de la opción: <NutrientsLine n={totals} />
        </p>
      )}
    </div>
  );
}

interface ItemRowProps {
  item: ItemDraft;
  prefix: string;
  errors: Record<string, string>;
  food: Food | undefined;
  alerts: ReadonlySet<string>;
  nutrients: { grams: number | null; n: Nutrients | null };
  onChange: (fn: (i: ItemDraft) => ItemDraft) => void;
  onRemove: () => void;
}

function ItemRow({ item: i, prefix, errors, food, alerts, nutrients, onChange, onRemove }: ItemRowProps) {
  const clash = (food?.allergenCodes ?? []).filter((a) => alerts.has(a));
  const err = (k: string) => errors[`${prefix}.${k}`];
  if (!i.foodId) {
    return (
      <li className="flex items-start gap-2">
        <div className="flex-1">
          <FormField id={`${prefix}-desc`} label="Texto libre" error={err('description') ?? err('foodId')}>
            <Input
              id={`${prefix}-desc`}
              placeholder="Ensalada verde al gusto"
              value={i.description}
              onChange={(e) => onChange((x) => ({ ...x, description: e.target.value }))}
            />
          </FormField>
        </div>
        <Button variant="ghost" size="sm" className="mt-7" onClick={onRemove} aria-label="Quitar línea">
          ✕
        </Button>
      </li>
    );
  }
  const unitValue = i.unit === 'portion' ? `p:${i.portionId ?? ''}` : i.unit;
  return (
    <li className="space-y-1 rounded-md bg-muted/50 p-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-40 flex-1 text-sm font-medium">
          {food?.name ?? 'Cargando alimento…'}
          {food && !food.isActive && <Badge className="ml-2">Archivado</Badge>}
          {clash.map((a) => (
            <Badge key={a} tone="danger" className="ml-2">
              {ALLERGENS[a as Allergen]}
            </Badge>
          ))}
        </span>
        <Input
          aria-label="Cantidad"
          inputMode="decimal"
          className="h-9 w-20"
          value={i.quantity}
          aria-invalid={!!err('quantity')}
          onChange={(e) => onChange((x) => ({ ...x, quantity: e.target.value }))}
        />
        <Select
          aria-label="Medida"
          className="h-9 w-44"
          value={unitValue}
          aria-invalid={!!(err('unit') ?? err('portionId'))}
          onChange={(e) => {
            const v = e.target.value;
            if (v.startsWith('p:')) onChange((x) => ({ ...x, unit: 'portion', portionId: v.slice(2) }));
            else onChange((x) => ({ ...x, unit: v as ItemUnit, portionId: null }));
          }}
        >
          {(food?.portions ?? []).map((po) => (
            <option key={po.id} value={`p:${po.id}`}>
              {po.name} ({formatNumber(po.grams, 0)} g)
            </option>
          ))}
          {i.unit === 'portion' && food && !food.portions.some((po) => po.id === i.portionId) && <option value={unitValue}>Medida guardada</option>}
          <option value="g">gramos</option>
          <option value="ml">mililitros</option>
        </Select>
        <Button variant="ghost" size="sm" onClick={onRemove} aria-label="Quitar línea">
          ✕
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
        {nutrients.n && (
          <span>
            {nutrients.grams != null && `${formatNumber(nutrients.grams, 0)} g · `}
            <NutrientsLine n={nutrients.n} />
          </span>
        )}
        <input
          aria-label="Aclaración"
          placeholder="Aclaración (opcional)"
          className="min-w-40 flex-1 bg-transparent py-1 text-xs focus:outline-none"
          value={i.description}
          onChange={(e) => onChange((x) => ({ ...x, description: e.target.value }))}
        />
      </div>
      {(err('quantity') ?? err('unit') ?? err('portionId') ?? err('foodId')) && (
        <p className="text-sm text-destructive">{err('quantity') ?? err('unit') ?? err('portionId') ?? err('foodId')}</p>
      )}
    </li>
  );
}

// -----------------------------------------------------------------------------
// Buscador de alimentos
// -----------------------------------------------------------------------------

export function FoodPicker({ id, onPick }: { id: string; onPick: (f: Food) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const term = useDebounced(q);
  const search = useFoodSearch({ q: term, enabled: open && term.trim().length >= 2 });
  const items = search.data?.items ?? [];
  const listId = `${id}-list`;
  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-expanded={open && items.length > 0}
        aria-controls={listId}
        aria-label="Buscar alimento"
        placeholder="Buscar alimento para agregar…"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
          if (e.key === 'Enter' && items[0]) {
            e.preventDefault();
            onPick(items[0]);
            setQ('');
          }
        }}
      />
      {open && term.trim().length >= 2 && (
        <ul id={listId} role="listbox" className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-md border bg-card shadow-lg">
          {search.isFetching && !items.length && <li className="px-3 py-2 text-sm text-muted-foreground">Buscando…</li>}
          {!search.isFetching && !items.length && <li className="px-3 py-2 text-sm text-muted-foreground">No hay alimentos con ese nombre.</li>}
          {items.map((f) => (
            <li key={f.id} role="option" aria-selected={false}>
              <button
                type="button"
                className="flex w-full items-baseline justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-muted"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick(f);
                  setQ('');
                  setOpen(false);
                }}
              >
                <span>
                  {f.name}
                  {f.brand && <span className="text-muted-foreground"> · {f.brand}</span>}
                  {!f.isPlatform && <Badge className="ml-2">Propio</Badge>}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {f.groupCode ? `${FOOD_GROUP_LABELS[f.groupCode as FoodGroupCode] ?? ''} · ` : ''}
                  {f.kcal100g != null ? `${formatNumber(f.kcal100g, 0)} kcal/100 g` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Suplementos
// -----------------------------------------------------------------------------

function SupplementsEditor({
  items,
  errors,
  onChange,
}: {
  items: SupplementDraft[];
  errors: Record<string, string>;
  onChange: (v: SupplementDraft[]) => void;
}) {
  const set = (key: string, patch: Partial<SupplementDraft>) => onChange(items.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  return (
    <Card>
      <CardHeader>
        <CardTitle>Suplementos</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {items.length === 0 && <p className="text-sm text-muted-foreground">Sin suplementos.</p>}
        {items.map((s, si) => {
          const p = `supplements.${si}`;
          return (
            <div key={s.key} className="space-y-2 rounded-md border p-3">
              <div className="grid gap-2 sm:grid-cols-[2fr_1fr_8rem_auto]">
                <FormField id={`${p}-name`} label="Suplemento" error={errors[`${p}.name`]}>
                  <Input id={`${p}-name`} value={s.name} onChange={(e) => set(s.key, { name: e.target.value })} />
                </FormField>
                <FormField id={`${p}-dose`} label="Dosis" error={errors[`${p}.dose`]}>
                  <Input id={`${p}-dose`} value={s.dose} onChange={(e) => set(s.key, { dose: e.target.value })} />
                </FormField>
                <FormField id={`${p}-time`} label="Hora" error={errors[`${p}.scheduledTime`]}>
                  <Input id={`${p}-time`} type="time" value={s.scheduledTime} onChange={(e) => set(s.key, { scheduledTime: e.target.value })} />
                </FormField>
                <Button variant="ghost" size="sm" className="sm:mt-7" onClick={() => onChange(items.filter((x) => x.key !== s.key))}>
                  Quitar
                </Button>
              </div>
              <FormField id={`${p}-timing`} label="Cuándo tomarlo" error={errors[`${p}.timingNote`]}>
                <Input id={`${p}-timing`} placeholder="Con el desayuno" value={s.timingNote} onChange={(e) => set(s.key, { timingNote: e.target.value })} />
              </FormField>
              <DaysPicker id={`${p}-days`} value={s.daysOfWeek} onChange={(v) => set(s.key, { daysOfWeek: v })} />
            </div>
          );
        })}
        <Button
          variant="outline"
          size="sm"
          onClick={() => onChange([...items, { key: newKey(), name: '', dose: '', timingNote: '', scheduledTime: '', daysOfWeek: 127 }])}
        >
          Agregar suplemento
        </Button>
      </CardContent>
    </Card>
  );
}
