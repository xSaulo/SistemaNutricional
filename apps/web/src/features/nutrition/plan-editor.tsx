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
} from '@sn/shared';
import { Apple, ChevronDown, Plus, Search, Send, Settings2, Trash2, Type } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { type ActiveDrag, Board, BoardBox, BoardCard, BoardColumn, DragHandle, type HandleProps, LibraryItem, moveBetween } from '@/components/board/board';
import { DaysPicker, daysLabel, EditorToolbar } from '@/components/board/editor-toolbar';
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
import { confirmDialog } from '@/components/confirm-dialog';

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

/** Colores de las columnas, en orden (solo variables del tema). */
const TONES = [
  { dot: 'bg-primary', edge: 'border-l-primary' },
  { dot: 'bg-warning-soft-foreground', edge: 'border-l-warning-soft-foreground' },
  { dot: 'bg-info-soft-foreground', edge: 'border-l-info-soft-foreground' },
  { dot: 'bg-violet-soft-foreground', edge: 'border-l-violet-soft-foreground' },
  { dot: 'bg-attention', edge: 'border-l-attention' },
] as const;
const toneOf = (i: number) => TONES[i % TONES.length]!;

function foodItem(f: Food): ItemDraft {
  const portion = f.portions.find((x) => x.isDefault) ?? f.portions[0];
  return portion
    ? { key: newKey(), foodId: f.id, portionId: portion.id, description: '', quantity: '1', unit: 'portion' }
    : { key: newKey(), foodId: f.id, portionId: null, description: '', quantity: '100', unit: 'g' };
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
  /** Guarda y publica el borrador (solo planes de cliente). */
  onPublish?: () => Promise<void>;
  /** Versión vigente de la que salió este borrador, para decirlo arriba. */
  baseVersion?: number | null;
}

/**
 * Editor de un plan en borrador o de una plantilla, como tablero (D143): la
 * base de alimentos a la izquierda y una columna por tiempo de comida. Los
 * alimentos se arrastran a la opción visible de cada tiempo, se reordenan y
 * pasan de un tiempo a otro; la cantidad y la medida se ajustan en la tarjeta.
 */
export function PlanEditor({ plan, kind, onSave, onClose, alertCodes = [], referenceKcal, onPublish, baseVersion }: PlanEditorProps) {
  const [draft, setDraft] = useState<Draft>(() => {
    const d = draftOf(plan);
    // Un plan vacío empieza con los tres tiempos de siempre, para tener dónde soltar.
    if (d.meals.length === 0) d.meals = (['breakfast', 'lunch', 'dinner'] as const).map(newMeal);
    return d;
  });
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [warnings, setWarnings] = useState(plan.warnings);
  const [picked, setPicked] = useState<Map<string, Food>>(new Map());
  const [activeOption, setActiveOption] = useState<Record<string, string>>({});
  const [target, setTarget] = useState<string | null>(null);
  const [showData, setShowData] = useState(false);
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

  /** Opción que se ve (y recibe lo que se suelta) en cada tiempo de comida. */
  const shownOption = (m: MealDraft) => m.options.find((o) => o.key === activeOption[m.key]) ?? m.options[0];
  const targetKey = draft.meals.some((m) => m.key === target) ? target : (draft.meals[0]?.key ?? null);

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

  /** Agrega un alimento a la opción visible de un tiempo (si no tiene opciones, crea la primera). */
  const insertFood = (f: Food, optionKey: string | null, mealKey: string, index?: number) => {
    remember(f);
    update((d) => ({
      ...d,
      meals: d.meals.map((m) => {
        if (m.key !== mealKey) return m;
        if (m.options.length === 0) return { ...m, options: [{ key: newKey(), label: 'Opción 1', notes: '', items: [foodItem(f)] }] };
        const ok = optionKey ?? m.options[0]!.key;
        return {
          ...m,
          options: m.options.map((o) => {
            if (o.key !== ok) return o;
            // El mismo alimento con la misma medida no se repite: se suma una porción (o 100 g).
            const fresh = foodItem(f);
            const same = o.items.find((i) => i.foodId === f.id && i.unit === fresh.unit && i.portionId === fresh.portionId && !i.description.trim());
            const q = same ? num(same.quantity) : null;
            if (same && q != null && !Number.isNaN(q)) {
              const step = num(fresh.quantity) ?? 1;
              return { ...o, items: o.items.map((i) => (i.key === same.key ? { ...i, quantity: String(Math.round((q + step) * 100) / 100) } : i)) };
            }
            const items = [...o.items];
            items.splice(index ?? items.length, 0, fresh);
            return { ...o, items };
          }),
        };
      }),
    }));
  };

  const moveItem = (itemKey: string, toOption: string, toIndex: number) =>
    update((d) => {
      const flat = d.meals.flatMap((m) => m.options);
      const from = flat.findIndex((o) => o.items.some((i) => i.key === itemKey));
      const to = flat.findIndex((o) => o.key === toOption);
      if (from < 0 || to < 0) return d;
      const lists = moveBetween(
        flat.map((o) => o.items),
        from,
        itemKey,
        to,
        toIndex,
      );
      let n = 0;
      return { ...d, meals: d.meals.map((m) => ({ ...m, options: m.options.map((o) => ({ ...o, items: lists[n++] ?? o.items })) })) };
    });

  const moveMeal = (from: number, to: number) =>
    update((d) => {
      const meals = [...d.meals];
      const [m] = meals.splice(from, 1);
      if (!m) return d;
      meals.splice(to, 0, m);
      return { ...d, meals };
    });

  const save = async (): Promise<boolean> => {
    const parsed = mealPlanContentSchema.safeParse(contentOf(draft, kind === 'client'));
    if (!parsed.success) {
      const errs = zodFieldErrors(parsed.error);
      for (const k of Object.keys(errs)) if (k.includes('.exchanges.')) errs[k] = 'Entre 0 y 30.';
      setErrors(errs);
      if (['title', 'validFrom', 'validTo', 'energyKcal', 'proteinG', 'carbsG', 'fatG', 'waterGoalMl', 'notes'].some((k) => errs[k])) setShowData(true);
      setMessage({ tone: 'error', text: 'Revisá los datos marcados en rojo.' });
      return false;
    }
    setSaving(true);
    try {
      const saved = await onSave(parsed.data);
      setErrors({});
      setDirty(false);
      setWarnings(saved.warnings);
      setMessage({ tone: 'info', text: 'Cambios guardados' });
      return true;
    } catch (err) {
      setErrors(fieldErrorsOf(err));
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'No se pudo guardar.' });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const publish = async () => {
    if (!onPublish) return;
    const ok = await confirmDialog(
      baseVersion != null
        ? {
            title: '¿Publicar esta versión?',
            description: `El cliente la ve desde hoy y la versión ${baseVersion} pasa al historial.`,
            confirmLabel: 'Publicar',
          }
        : { title: '¿Publicar el plan?', description: 'El cliente lo verá en su portal desde hoy.', confirmLabel: 'Publicar' },
    );
    if (!ok) return;
    if (!(await save())) return;
    setPublishing(true);
    try {
      await onPublish();
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'No se pudo publicar.' });
    } finally {
      setPublishing(false);
    }
  };

  const close = async () => {
    if (
      dirty &&
      !(await confirmDialog({
        title: '¿Cerrar de todos modos?',
        description: 'Tenés cambios sin guardar.',
        confirmLabel: 'Cerrar sin guardar',
        cancelLabel: 'Seguir editando',
        tone: 'danger',
      }))
    )
      return;
    onClose();
  };

  const [addType, setAddType] = useState<MealType>('breakfast');
  const showExchanges = draft.planType !== 'menu';
  const showMenu = draft.planType !== 'exchanges';

  const findItem = (key: string) => {
    for (const [mi, m] of draft.meals.entries()) for (const o of m.options) for (const i of o.items) if (i.key === key) return { i, mi };
    return null;
  };
  const itemName = (i: ItemDraft) => (i.foodId ? (foods.get(i.foodId)?.name ?? 'Alimento') : i.description || 'Texto libre');
  const describe = (a: ActiveDrag) => {
    if (a.kind === 'library') return (a.payload as Food).name;
    if (a.kind === 'column') return draft.meals.find((m) => m.key === a.id)?.name || 'el tiempo de comida';
    const found = findItem(a.id);
    return found ? itemName(found.i) : 'el alimento';
  };
  const overlay = (a: ActiveDrag) => {
    if (a.kind === 'library') return <FoodCard food={a.payload as Food} className="w-72 shadow-xl" />;
    if (a.kind === 'column') {
      const m = draft.meals.find((x) => x.key === a.id);
      return (
        <div className="w-80 rounded-2xl border bg-card p-3 shadow-xl">
          <p className="font-semibold">{m?.name}</p>
          <p className="text-xs text-muted-foreground">{m?.scheduledTime || 'Sin hora'}</p>
        </div>
      );
    }
    const found = findItem(a.id);
    if (!found) return null;
    const n = lineNutrients(found.i, foods).n;
    return (
      <div className={cn('w-76 rounded-xl border border-l-4 bg-card p-3 shadow-xl', toneOf(found.mi).edge)}>
        <p className="text-sm font-medium">{itemName(found.i)}</p>
        {n && <p className="text-xs text-muted-foreground">{formatNumber(n.energyKcal, 0)} kcal</p>}
      </div>
    );
  };

  const mealsCard = (
    <div className="board-scroll flex items-start gap-3 overflow-x-auto pb-4">
      {draft.meals.map((m, mi) => (
        <MealColumn
          key={m.key}
          meal={m}
          index={mi}
          errors={errors}
          foods={foods}
          alerts={alerts}
          showExchanges={showExchanges}
          showMenu={showMenu}
          exchangeTotals={mealExchangeTotals(m)}
          optionTotals={optionTotals}
          shown={shownOption(m)}
          onShow={(key) => setActiveOption((s) => ({ ...s, [m.key]: key }))}
          onChange={(fn) => setMeal(m.key, fn)}
          onRemove={() => update((d) => ({ ...d, meals: d.meals.filter((x) => x.key !== m.key) }))}
        />
      ))}
      <div className="flex w-64 shrink-0 flex-col gap-2 rounded-2xl border-2 border-dashed p-4">
        <p className="text-sm font-medium text-muted-foreground">Agregar tiempo de comida</p>
        <Select aria-label="Tiempo de comida" className="h-9" value={addType} onChange={(e) => setAddType(e.target.value as MealType)}>
          {Object.entries(MEAL_TYPES).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </Select>
        <Button variant="outline" size="sm" onClick={() => update((d) => ({ ...d, meals: [...d.meals, newMeal(addType)] }))}>
          <Plus className="size-4" aria-hidden /> Agregar
        </Button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <EditorToolbar
        title={draft.title || (kind === 'template' ? 'Plantilla de plan' : 'Borrador de plan')}
        subtitle={
          baseVersion != null
            ? `Editando la versión ${baseVersion} · el cliente sigue viendo la vigente hasta que publiqués`
            : `${kind === 'template' ? 'Plantilla' : 'Borrador'} · ${PLAN_TYPES[draft.planType]} · ${draft.meals.length} ${draft.meals.length === 1 ? 'tiempo de comida' : 'tiempos de comida'}`
        }
        dirty={dirty}
        saving={saving || publishing}
        message={message}
        onSave={() => void save()}
        onClose={close}
        extra={
          onPublish && (
            <Button onClick={() => void publish()} disabled={saving || publishing}>
              <Send className="size-4" aria-hidden /> {publishing ? 'Publicando…' : 'Publicar'}
            </Button>
          )
        }
      />
      {errors.meals && <Alert>{errors.meals}</Alert>}
      {kind === 'client' && <WarningsAlert warnings={dirty ? [] : warnings} />}

      <Card className="overflow-hidden">
        <button
          type="button"
          aria-expanded={showData}
          onClick={() => setShowData((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-muted/40"
        >
          <span>
            <span className="block font-semibold">Datos y metas del plan</span>
            <span className="block text-sm text-muted-foreground">
              {[
                PLAN_TYPES[draft.planType],
                draft.energyKcal ? `${draft.energyKcal} kcal` : 'Sin meta de energía',
                draft.waterGoalMl ? `${draft.waterGoalMl} ml de agua` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
          <ChevronDown className={cn('size-5 text-muted-foreground transition-transform duration-200', showData && 'rotate-180')} aria-hidden />
        </button>
        <div className={cn('grid transition-[grid-template-rows] duration-300 ease-out', showData ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
          <div className="overflow-hidden">
            <CardContent className="grid gap-4 border-t pt-5 sm:grid-cols-2">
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
                <NumberField id="plan-kcal" label="Energía (kcal)" value={draft.energyKcal} error={errors.energyKcal} onChange={(v) => setField('energyKcal', v)} />
                <NumberField id="plan-prot" label="Proteína (g)" value={draft.proteinG} error={errors.proteinG} onChange={(v) => setField('proteinG', v)} />
                <NumberField id="plan-carb" label="Carbohidratos (g)" value={draft.carbsG} error={errors.carbsG} onChange={(v) => setField('carbsG', v)} />
                <NumberField id="plan-fat" label="Grasa (g)" value={draft.fatG} error={errors.fatG} onChange={(v) => setField('fatG', v)} />
                <NumberField id="plan-water" label="Agua (ml)" value={draft.waterGoalMl} error={errors.waterGoalMl} onChange={(v) => setField('waterGoalMl', v)} />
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
          </div>
        </div>
      </Card>

      <DayTotals draft={draft} exchanges={dayExchanges} firstOptions={dayFirstOptions} />

      <Board
        columns={draft.meals.map((m) => m.key)}
        boxes={showMenu ? draft.meals.flatMap((m) => { const o = shownOption(m); return o ? [{ id: o.key, items: o.items.map((i) => i.key) }] : []; }) : []}
        onMoveItem={moveItem}
        onMoveColumn={moveMeal}
        onDropLibrary={(payload, box, index) => {
          const meal = draft.meals.find((m) => m.options.some((o) => o.key === box));
          if (meal) insertFood(payload as Food, box, meal.key, index);
        }}
        renderOverlay={overlay}
        describe={describe}
      >
        {showMenu ? (
          <div className="grid items-start gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
            <FoodLibrary
              meals={draft.meals}
              target={targetKey}
              alerts={alerts}
              onTarget={setTarget}
              onAdd={(f) => {
                const m = draft.meals.find((x) => x.key === targetKey);
                if (m) insertFood(f, shownOption(m)?.key ?? null, m.key);
              }}
            />
            {mealsCard}
          </div>
        ) : (
          mealsCard
        )}
      </Board>
      <p className="text-xs text-muted-foreground">
        Arrastrá los alimentos desde la base a la opción que se ve en cada tiempo de comida, o tocá + para agregarlos al tiempo elegido. Las tarjetas se
        reordenan y pasan de un tiempo a otro arrastrando su agarradera; con el teclado: espacio para tomar, flechas para mover y espacio para soltar.
      </p>

      {/* En el plan de un cliente los suplementos van en «Medicamentos y suplementos» (D156). */}
      {kind === 'template' && (
        <SupplementsEditor items={draft.supplements} errors={errors} onChange={(supplements) => update((d) => ({ ...d, supplements }))} />
      )}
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
// Totales del día
// -----------------------------------------------------------------------------

function Meter({ label, target, value, unit, tone }: { label: string; target: string; value: number; unit: string; tone: string }) {
  const t = num(target);
  const hasTarget = t != null && !Number.isNaN(t) && t > 0;
  const pct = hasTarget ? Math.round((value / t) * 100) : null;
  const off = pct != null && Math.abs(pct - 100) > 10;
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {pct != null && <span className={cn('text-xs font-semibold tabular-nums', off ? 'text-destructive' : 'text-primary')}>{pct} %</span>}
      </div>
      <p className="text-lg leading-none font-semibold tabular-nums">
        {formatNumber(value, unit === 'kcal' ? 0 : 1)}
        <span className="text-sm font-normal text-muted-foreground">
          {hasTarget ? ` / ${formatNumber(t, unit === 'kcal' ? 0 : 1)}` : ''} {unit}
        </span>
      </p>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div
          className={cn('h-full rounded-full transition-[width] duration-500 ease-out', off ? 'bg-destructive' : tone)}
          style={{ width: `${Math.min(100, pct ?? 0)}%` }}
        />
      </div>
    </div>
  );
}

function DayTotals({ draft, exchanges, firstOptions }: { draft: Draft; exchanges: Nutrients; firstOptions: Nutrients }) {
  const menu = draft.planType !== 'exchanges';
  const n = menu ? firstOptions : exchanges;
  const dist = macroDistribution(n);
  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">
          Total del día{' '}
          <span className="font-normal text-muted-foreground">· {menu ? 'primera opción de cada tiempo' : 'por intercambios'}</span>
        </p>
        {dist && (
          <p className="text-xs text-muted-foreground">
            Proteína {dist.protein} % · carbohidratos {dist.carbs} % · grasa {dist.fat} %
          </p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Meter label="Energía" target={draft.energyKcal} value={n.energyKcal} unit="kcal" tone="bg-primary" />
        <Meter label="Proteína" target={draft.proteinG} value={n.proteinG} unit="g" tone="bg-info-soft-foreground" />
        <Meter label="Carbohidratos" target={draft.carbsG} value={n.carbsG} unit="g" tone="bg-warning-soft-foreground" />
        <Meter label="Grasa" target={draft.fatG} value={n.fatG} unit="g" tone="bg-violet-soft-foreground" />
      </div>
      <p className="text-xs text-muted-foreground">
        {draft.planType === 'mixed' && (
          <>
            Por intercambios: <NutrientsLine n={exchanges} />.{' '}
          </>
        )}
        El porcentaje compara con la meta del plan y se marca en rojo cuando se aleja más de 10 %.
      </p>
    </Card>
  );
}

// -----------------------------------------------------------------------------
// Columna de un tiempo de comida
// -----------------------------------------------------------------------------

interface MealColumnProps {
  meal: MealDraft;
  index: number;
  errors: Record<string, string>;
  foods: ReadonlyMap<string, Food>;
  alerts: ReadonlySet<string>;
  showExchanges: boolean;
  showMenu: boolean;
  exchangeTotals: Nutrients;
  optionTotals: (o: OptionDraft) => Nutrients;
  shown: OptionDraft | undefined;
  onShow: (optionKey: string) => void;
  onChange: (fn: (m: MealDraft) => MealDraft) => void;
  onRemove: () => void;
}

function MealColumn({
  meal: m,
  index: mi,
  errors,
  foods,
  alerts,
  showExchanges,
  showMenu,
  exchangeTotals,
  optionTotals,
  shown,
  onShow,
  onChange,
  onRemove,
}: MealColumnProps) {
  const p = `meals.${mi}`;
  const tone = toneOf(mi);
  const settingsError = ['name', 'scheduledTime', 'daysOfWeek', 'instructions'].some((k) => errors[`${p}.${k}`]);
  const exchangeError = Object.keys(errors).some((k) => k.startsWith(`${p}.exchanges.`));
  const [open, setOpen] = useState(false);
  const [exOpen, setExOpen] = useState(!showMenu);
  const showSettings = open || settingsError;
  const showEx = exOpen || exchangeError || !showMenu;
  const oi = shown ? m.options.findIndex((o) => o.key === shown.key) : -1;
  const op = `${p}.options.${oi}`;
  const totals = shown ? optionTotals(shown) : null;
  const exCount = Object.values(m.exchanges).filter((v) => v && v.trim()).length;
  const setOption = (key: string, fn: (o: OptionDraft) => OptionDraft) =>
    onChange((x) => ({ ...x, options: x.options.map((o) => (o.key === key ? fn(o) : o)) }));

  return (
    <BoardColumn id={m.key} name={m.name || MEAL_TYPES[m.mealType].label} className="w-80">
      {(handle) => (
        <>
          <header className="space-y-1 px-3 pt-3">
            <div className="flex items-center gap-1.5">
              <DragHandle {...handle} label={`Mover ${m.name}`} />
              <span className={cn('size-2.5 shrink-0 rounded-full', tone.dot)} aria-hidden />
              <input
                aria-label="Nombre del tiempo de comida"
                value={m.name}
                aria-invalid={!!errors[`${p}.name`]}
                onChange={(e) => onChange((x) => ({ ...x, name: e.target.value }))}
                className="min-w-0 flex-1 rounded-md bg-transparent px-1 py-0.5 font-semibold focus:bg-card focus:outline-none focus:ring-2 focus:ring-ring aria-invalid:ring-2 aria-invalid:ring-destructive"
              />
              {showMenu && totals && (
                <span className="rounded-full bg-card px-2 py-0.5 text-xs font-semibold text-muted-foreground tabular-nums">{formatNumber(totals.energyKcal, 0)} kcal</span>
              )}
              <button
                type="button"
                aria-label="Ajustes del tiempo de comida"
                aria-expanded={showSettings}
                onClick={() => setOpen((v) => !v)}
                className={cn('flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-card hover:text-foreground', showSettings && 'bg-card text-foreground')}
              >
                <Settings2 className="size-4" aria-hidden />
              </button>
            </div>
            <p className="truncate pl-9 text-xs text-muted-foreground">{[m.scheduledTime || 'Sin hora', daysLabel(m.daysOfWeek)].join(' · ')}</p>
          </header>

          <div className={cn('grid transition-[grid-template-rows] duration-300 ease-out', showSettings ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
            <div className="overflow-hidden">
              <div className="mx-2 mt-2 space-y-3 rounded-xl border bg-card p-3">
                <div className="grid grid-cols-[7.5rem_1fr] gap-2">
                  <FormField id={`${p}-time`} label="Hora" error={errors[`${p}.scheduledTime`]}>
                    <Input className="h-9" id={`${p}-time`} type="time" value={m.scheduledTime} onChange={(e) => onChange((x) => ({ ...x, scheduledTime: e.target.value }))} />
                  </FormField>
                  <FormField id={`${p}-days`} label="Días" error={errors[`${p}.daysOfWeek`]}>
                    <DaysPicker compact id={`${p}-days`} value={m.daysOfWeek} onChange={(v) => onChange((x) => ({ ...x, daysOfWeek: v }))} />
                  </FormField>
                </div>
                <FormField id={`${p}-instr`} label="Indicaciones" error={errors[`${p}.instructions`]}>
                  <Textarea id={`${p}-instr`} rows={2} value={m.instructions} onChange={(e) => onChange((x) => ({ ...x, instructions: e.target.value }))} />
                </FormField>
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full text-destructive hover:bg-destructive/10"
                  onClick={async () => {
                    if (await confirmDialog({ title: `¿Quitar ${m.name || 'este tiempo de comida'}?`, confirmLabel: 'Quitar', tone: 'danger' })) onRemove();
                  }}
                >
                  <Trash2 className="size-4" aria-hidden /> Quitar tiempo de comida
                </Button>
              </div>
            </div>
          </div>

          {showExchanges && (
            <div className="mx-2 mt-2 rounded-xl border bg-card">
              <button
                type="button"
                aria-expanded={showEx}
                onClick={() => setExOpen((v) => !v)}
                disabled={!showMenu}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm"
              >
                <span className="font-medium">
                  Intercambios
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    {exCount ? `${exCount} grupos · ${formatNumber(exchangeTotals.energyKcal, 0)} kcal` : 'sin porciones'}
                  </span>
                </span>
                {showMenu && <ChevronDown className={cn('size-4 text-muted-foreground transition-transform duration-200', showEx && 'rotate-180')} aria-hidden />}
              </button>
              <div className={cn('grid transition-[grid-template-rows] duration-300 ease-out', showEx ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
                <div className="overflow-hidden">
                  <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 border-t px-3 pt-2 pb-3">
                    {FOOD_GROUP_CODES.map((code) => {
                      const id = `${p}-ex-${code}`;
                      const error = errors[`${p}.exchanges.${code}`];
                      return (
                        <div key={code} className="min-w-0">
                          <label htmlFor={id} className="block truncate text-[11px] font-medium text-muted-foreground" title={FOOD_GROUP_LABELS[code]}>
                            {FOOD_GROUP_LABELS[code]}
                          </label>
                          <Input
                            id={id}
                            inputMode="decimal"
                            className="h-8 px-2 text-sm"
                            aria-invalid={!!error}
                            value={m.exchanges[code] ?? ''}
                            onChange={(e) => onChange((x) => ({ ...x, exchanges: { ...x.exchanges, [code]: e.target.value } }))}
                          />
                          {error && <p className="text-[11px] text-destructive">{error}</p>}
                        </div>
                      );
                    })}
                  </div>
                  {exchangeTotals.energyKcal > 0 && (
                    <p className="border-t px-3 py-2 text-xs text-muted-foreground">
                      <NutrientsLine n={exchangeTotals} />
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {showMenu && (
            <>
              <div role="tablist" aria-label="Opciones" className="mx-2 mt-2 flex flex-wrap items-center gap-1">
                {m.options.map((o, i) => {
                  const bad = Object.keys(errors).some((k) => k.startsWith(`${p}.options.${i}.`));
                  const on = o.key === shown?.key;
                  return (
                    <button
                      key={o.key}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      onClick={() => onShow(o.key)}
                      className={cn(
                        'relative rounded-full px-3 py-1 text-xs font-medium transition-colors',
                        on ? 'bg-primary text-primary-foreground shadow-sm' : 'bg-card text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {o.label || `Opción ${i + 1}`}
                      {bad && <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-destructive" aria-label="con errores" />}
                    </button>
                  );
                })}
                <button
                  type="button"
                  aria-label="Agregar opción"
                  title="Agregar opción"
                  onClick={() => {
                    const key = newKey();
                    onChange((x) => ({ ...x, options: [...x.options, { key, label: `Opción ${x.options.length + 1}`, notes: '', items: [] }] }));
                    onShow(key);
                  }}
                  className="flex size-6 items-center justify-center rounded-full bg-card text-muted-foreground transition-colors hover:bg-primary hover:text-primary-foreground"
                >
                  <Plus className="size-3.5" aria-hidden />
                </button>
              </div>

              {shown ? (
                <>
                  <div className="mx-2 mt-2 flex items-center gap-1">
                    <input
                      aria-label="Nombre de la opción"
                      value={shown.label}
                      aria-invalid={!!errors[`${op}.label`]}
                      onChange={(e) => setOption(shown.key, (x) => ({ ...x, label: e.target.value }))}
                      className="min-w-0 flex-1 rounded-md bg-transparent px-1 py-0.5 text-xs font-medium text-muted-foreground focus:bg-card focus:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <button
                      type="button"
                      aria-label={`Quitar ${shown.label || 'la opción'}`}
                      title="Quitar opción"
                      onClick={async () => {
                        if (
                          shown.items.length &&
                          !(await confirmDialog({ title: `¿Quitar ${shown.label || 'la opción'} y sus alimentos?`, confirmLabel: 'Quitar', tone: 'danger' }))
                        )
                          return;
                        onChange((x) => ({ ...x, options: x.options.filter((y) => y.key !== shown.key) }));
                      }}
                      className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                    </button>
                  </div>
                  <BoardBox
                    id={shown.key}
                    items={shown.items.map((i) => i.key)}
                    empty={
                      <>
                        <Apple className="size-5" aria-hidden />
                        Arrastrá alimentos aquí
                      </>
                    }
                  >
                    {shown.items.map((i, ii) => (
                      <BoardCard key={i.key} id={i.key}>
                        {(h) => (
                          <ItemCard
                            item={i}
                            prefix={`${op}.items.${ii}`}
                            edge={tone.edge}
                            handle={h}
                            errors={errors}
                            food={i.foodId ? foods.get(i.foodId) : undefined}
                            alerts={alerts}
                            nutrients={lineNutrients(i, foods)}
                            onChange={(fn) => setOption(shown.key, (x) => ({ ...x, items: x.items.map((y) => (y.key === i.key ? fn(y) : y)) }))}
                            onRemove={() => setOption(shown.key, (x) => ({ ...x, items: x.items.filter((y) => y.key !== i.key) }))}
                          />
                        )}
                      </BoardCard>
                    ))}
                  </BoardBox>
                  <div className="space-y-2 px-3 pb-3">
                    <button
                      type="button"
                      onClick={() =>
                        setOption(shown.key, (x) => ({
                          ...x,
                          items: [...x.items, { key: newKey(), foodId: null, portionId: null, description: '', quantity: '', unit: '' }],
                        }))
                      }
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-card hover:text-primary"
                    >
                      <Type className="size-3.5" aria-hidden /> Agregar texto libre
                    </button>
                    <input
                      aria-label="Notas de la opción"
                      placeholder="Notas de la opción (opcional)"
                      value={shown.notes}
                      aria-invalid={!!errors[`${op}.notes`]}
                      onChange={(e) => setOption(shown.key, (x) => ({ ...x, notes: e.target.value }))}
                      className="w-full rounded-md border border-transparent bg-transparent px-2 py-1 text-xs focus:border-input focus:bg-card focus:outline-none"
                    />
                    {totals && totals.energyKcal > 0 && (
                      <p className="text-xs text-muted-foreground">
                        <NutrientsLine n={totals} />
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <p className="px-3 py-6 text-center text-sm text-muted-foreground">Sin opciones. Tocá + para agregar una.</p>
              )}
            </>
          )}
          {!showMenu && <div className="pb-2" />}
        </>
      )}
    </BoardColumn>
  );
}

// -----------------------------------------------------------------------------
// Tarjeta de un alimento
// -----------------------------------------------------------------------------

interface ItemCardProps {
  item: ItemDraft;
  prefix: string;
  edge: string;
  handle: HandleProps;
  errors: Record<string, string>;
  food: Food | undefined;
  alerts: ReadonlySet<string>;
  nutrients: { grams: number | null; n: Nutrients | null };
  onChange: (fn: (i: ItemDraft) => ItemDraft) => void;
  onRemove: () => void;
}

function ItemCard({ item: i, prefix, edge, handle, errors, food, alerts, nutrients, onChange, onRemove }: ItemCardProps) {
  const clash = (food?.allergenCodes ?? []).filter((a) => alerts.has(a));
  const err = (k: string) => errors[`${prefix}.${k}`];
  const lineError = err('quantity') ?? err('unit') ?? err('portionId') ?? err('foodId') ?? err('description');
  const removeButton = (
    <button
      type="button"
      aria-label="Quitar"
      onClick={onRemove}
      className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
    >
      <Trash2 className="size-4" aria-hidden />
    </button>
  );
  const shell = cn(
    'rounded-xl border border-l-4 bg-card p-2.5 shadow-[0_1px_2px_rgb(16_24_40/0.05)] transition-shadow hover:shadow-md',
    edge,
    (lineError || clash.length > 0) && 'border-destructive',
  );

  if (!i.foodId) {
    return (
      <article className={shell}>
        <div className="flex items-center gap-1">
          <DragHandle {...handle} label={`Mover ${i.description || 'texto libre'}`} />
          <input
            aria-label="Texto libre"
            placeholder="Ensalada verde al gusto"
            value={i.description}
            aria-invalid={!!lineError}
            onChange={(e) => onChange((x) => ({ ...x, description: e.target.value }))}
            className="min-w-0 flex-1 rounded-md border border-input bg-card px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
          {removeButton}
        </div>
        {lineError && <p className="mt-1 text-xs text-destructive">{lineError}</p>}
      </article>
    );
  }
  const unitValue = i.unit === 'portion' ? `p:${i.portionId ?? ''}` : i.unit;
  return (
    <article className={shell}>
      <div className="flex items-start gap-1">
        <DragHandle {...handle} label={`Mover ${food?.name ?? 'alimento'}`} />
        <div className="min-w-0 flex-1 pt-0.5">
          <p className="text-sm leading-tight font-medium">
            {food?.name ?? <span className="skeleton inline-block h-4 w-32 rounded" aria-label="Cargando alimento" />}
          </p>
          {(clash.length > 0 || (food && !food.isActive)) && (
            <div className="mt-1 flex flex-wrap gap-1">
              {food && !food.isActive && <Badge>Archivado</Badge>}
              {clash.map((a) => (
                <Badge key={a} tone="danger">
                  {ALLERGENS[a as Allergen]}
                </Badge>
              ))}
            </div>
          )}
        </div>
        {removeButton}
      </div>
      <div className="mt-2 flex gap-1.5">
        <Input
          aria-label="Cantidad"
          inputMode="decimal"
          className="h-8 w-16 px-2 text-sm"
          value={i.quantity}
          aria-invalid={!!err('quantity')}
          onChange={(e) => onChange((x) => ({ ...x, quantity: e.target.value }))}
        />
        <Select
          aria-label="Medida"
          className="h-8 min-w-0 flex-1 text-sm"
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
      </div>
      {nutrients.n && (
        <p className="mt-1.5 text-[11px] text-muted-foreground tabular-nums">
          {nutrients.grams != null && `${formatNumber(nutrients.grams, 0)} g · `}
          <NutrientsLine n={nutrients.n} />
        </p>
      )}
      <input
        aria-label="Aclaración"
        placeholder="Aclaración (opcional)"
        className="mt-1 w-full rounded-md border border-transparent bg-transparent px-1 py-0.5 text-xs focus:border-input focus:outline-none"
        value={i.description}
        onChange={(e) => onChange((x) => ({ ...x, description: e.target.value }))}
      />
      {lineError && <p className="mt-1 text-xs text-destructive">{lineError}</p>}
    </article>
  );
}

// -----------------------------------------------------------------------------
// Base de alimentos
// -----------------------------------------------------------------------------

function FoodCard({ food: f, alerts, className }: { food: Food; alerts?: ReadonlySet<string>; className?: string }) {
  const clash = alerts ? f.allergenCodes.filter((a) => alerts.has(a)) : [];
  return (
    <div className={cn('flex items-center gap-2.5 rounded-xl border bg-card p-2', className)}>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
        <Apple className="size-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">
          {f.name}
          {f.brand && <span className="font-normal text-muted-foreground"> · {f.brand}</span>}
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {[f.groupCode ? FOOD_GROUP_LABELS[f.groupCode as FoodGroupCode] : null, f.kcal100g != null ? `${formatNumber(f.kcal100g, 0)} kcal/100 g` : null]
            .filter(Boolean)
            .join(' · ') || 'Alimento'}
        </span>
        {clash.length > 0 && (
          <span className="mt-0.5 block truncate text-xs font-medium text-destructive">Choca con: {clash.map((a) => ALLERGENS[a as Allergen]).join(', ')}</span>
        )}
      </span>
    </div>
  );
}

function FoodLibrary({
  meals,
  target,
  alerts,
  onTarget,
  onAdd,
}: {
  meals: MealDraft[];
  target: string | null;
  alerts: ReadonlySet<string>;
  onTarget: (key: string) => void;
  onAdd: (f: Food) => void;
}) {
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<FoodGroupCode | ''>('');
  const term = useDebounced(q);
  const search = useFoodSearch({ q: term, group });
  const items = search.data?.items ?? [];
  const targetName = meals.find((m) => m.key === target)?.name;
  return (
    <aside aria-label="Base de alimentos" className="flex max-h-[22rem] flex-col rounded-2xl border bg-card lg:sticky lg:top-28 lg:max-h-[calc(100vh-9rem)]">
      <div className="space-y-2 border-b p-3">
        <div>
          <p className="font-semibold">Alimentos</p>
          <p className="text-xs text-muted-foreground">Arrastralos a un tiempo de comida.</p>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Buscar alimento" placeholder="Buscar alimento…" className="h-9 pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select aria-label="Grupo" className="h-9" value={group} onChange={(e) => setGroup(e.target.value as FoodGroupCode | '')}>
          <option value="">Todos los grupos</option>
          {FOOD_GROUP_CODES.map((code) => (
            <option key={code} value={code}>
              {FOOD_GROUP_LABELS[code]}
            </option>
          ))}
        </Select>
        {meals.length > 1 && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="shrink-0">El + agrega a</span>
            <Select aria-label="Tiempo de comida donde agrega el botón +" className="h-8 text-xs" value={target ?? ''} onChange={(e) => onTarget(e.target.value)}>
              {meals.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.name || MEAL_TYPES[m.mealType].label}
                </option>
              ))}
            </Select>
          </label>
        )}
      </div>
      <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2" aria-busy={search.isFetching}>
        {search.isPending &&
          Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="skeleton h-14 rounded-xl" aria-hidden />
          ))}
        {search.data && items.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted-foreground">No hay alimentos con ese nombre.</li>}
        {items.map((f) => (
          <li key={f.id} className="group relative">
            <LibraryItem id={f.id} payload={f} name={f.name} className="border-transparent">
              <FoodCard food={f} alerts={alerts} className="border-0 bg-transparent pr-10" />
            </LibraryItem>
            <button
              type="button"
              disabled={!target}
              aria-label={`Agregar ${f.name}${targetName ? ` a ${targetName}` : ''}`}
              title={targetName ? `Agregar a ${targetName}` : 'Primero agregá un tiempo de comida'}
              onClick={() => onAdd(f)}
              className="absolute top-1/2 right-2 flex size-7 -translate-y-1/2 items-center justify-center rounded-full bg-secondary text-primary opacity-70 transition-[opacity,transform,background-color] group-hover:opacity-100 hover:scale-110 hover:bg-primary hover:text-primary-foreground focus-visible:opacity-100 disabled:opacity-30"
            >
              <Plus className="size-4" aria-hidden />
            </button>
          </li>
        ))}
        {search.data?.nextCursor && <li className="px-2 py-2 text-center text-xs text-muted-foreground">Hay más: afiná la búsqueda.</li>}
      </ul>
    </aside>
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
        <p className="text-sm text-muted-foreground">Al usar la plantilla con un cliente se agregan a sus «Medicamentos y suplementos».</p>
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
