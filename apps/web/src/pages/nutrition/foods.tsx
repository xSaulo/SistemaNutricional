import {
  type Allergen,
  ALLERGENS,
  type Food,
  type FoodGroup,
  FOOD_GROUP_CODES,
  FOOD_GROUP_LABELS,
  type FoodGroupCode,
  foodGroupUpdateSchema,
  foodInputSchema,
  type Page,
} from '@sn/shared';
import { Apple } from 'lucide-react';
import { DataPanel, PanelFooter, PanelToolbar, SearchField } from '@/components/data-panel';
import { EmptyState } from '@/components/empty-state';
import { keepPreviousData, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { FormField } from '@/components/form-field';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useCan } from '@/features/auth/permissions';
import { nutritionKeys, useDebounced, useFoodGroups } from '@/features/nutrition/queries';
import { api, fieldErrorsOf } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { Loading } from '@/components/loading';

const str = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','));
const groupLabel = (code: string | null) => (code ? (FOOD_GROUP_LABELS[code as FoodGroupCode] ?? code) : 'Sin grupo');

/** Base de alimentos: la de la plataforma y los propios de la organización. */
export function FoodsPage() {
  const can = useCan();
  const manage = can('nutrition.foods.manage');
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<FoodGroupCode | ''>('');
  const [scope, setScope] = useState<'all' | 'own'>('all');
  const [inactive, setInactive] = useState(false);
  const [form, setForm] = useState<{ food: Food | null; copy: boolean } | null>(null);
  const [showGroups, setShowGroups] = useState(false);
  const term = useDebounced(q.trim());

  const list = useInfiniteQuery({
    queryKey: [...nutritionKeys.foodSearch(term, group, scope, inactive), 'pages'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: '30', scope });
      if (term) params.set('q', term);
      if (group) params.set('group', group);
      if (inactive) params.set('includeInactive', '1');
      if (pageParam) params.set('cursor', pageParam);
      return api<Page<Food>>(`/foods?${params}`);
    },
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
  });
  const foods = list.data?.pages.flatMap((p) => p.items) ?? [];

  if (form) return <FoodForm food={form.food} copy={form.copy} onDone={() => setForm(null)} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Alimentos"
        description="La base de la plataforma y los alimentos propios de tu equipo."
        actions={
          manage && (
            <>
              <Button variant="outline" onClick={() => setShowGroups((v) => !v)}>
                {showGroups ? 'Ocultar intercambios' : 'Valores de intercambio'}
              </Button>
              <Button onClick={() => setForm({ food: null, copy: false })}>Nuevo alimento</Button>
            </>
          )
        }
      />
      {showGroups && <ExchangeValuesCard />}

      <DataPanel label="Alimentos">
        <PanelToolbar>
          <SearchField value={q} onChange={setQ} placeholder="Buscar por nombre…" label="Buscar alimentos" />
          <Select aria-label="Grupo" className="h-10 sm:w-48" value={group} onChange={(e) => setGroup(e.target.value as FoodGroupCode | '')}>
            <option value="">Todos los grupos</option>
            {FOOD_GROUP_CODES.map((c) => (
              <option key={c} value={c}>
                {FOOD_GROUP_LABELS[c]}
              </option>
            ))}
          </Select>
          <Select aria-label="Origen" className="h-10 sm:w-44" value={scope} onChange={(e) => setScope(e.target.value as 'all' | 'own')}>
            <option value="all">Todos</option>
            <option value="own">Solo los propios</option>
          </Select>
          {manage && (
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} />
              Ver archivados
            </label>
          )}
        </PanelToolbar>
        {list.error && <Alert className="m-4">{list.error.message}</Alert>}
        {list.isPending && <Loading className="p-5" />}
        {list.data && foods.length === 0 && (
          <EmptyState
            icon={Apple}
            title="Sin resultados"
            description="No hay alimentos con esos filtros. Probá con otra palabra o con todos los grupos."
            className="rounded-none border-0"
          />
        )}
        {foods.length > 0 && (
          <>
            <ul className="divide-y md:hidden">
              {foods.map((f) => (
                <li key={f.id} className="space-y-3 p-4">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">
                        {f.name}
                        {f.brand && <span className="font-normal text-muted-foreground"> · {f.brand}</span>}
                      </p>
                      <p className="text-sm text-muted-foreground">{groupLabel(f.groupCode)}</p>
                    </div>
                    <p className="shrink-0 text-right">
                      <span className="text-2xl font-bold">{f.kcal100g != null ? formatNumber(f.kcal100g, 0) : '—'}</span>
                      <span className="block text-xs text-muted-foreground">kcal / 100 g</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs">
                    <span className="rounded-full bg-secondary px-3 py-1 font-semibold text-secondary-foreground">
                      Prot. {f.protein100g != null ? formatNumber(f.protein100g) : '—'} g
                    </span>
                    <span className="rounded-full bg-accent-soft px-3 py-1 font-semibold">Carb. {f.carbs100g != null ? formatNumber(f.carbs100g) : '—'} g</span>
                    <span className="rounded-full bg-attention-soft px-3 py-1 font-semibold">Grasa {f.fat100g != null ? formatNumber(f.fat100g) : '—'} g</span>
                  </div>
                  {(!f.isPlatform || !f.isActive || f.allergenCodes.length > 0) && (
                    <div className="flex flex-wrap gap-1">
                      {!f.isPlatform && <Badge tone="primary">Propio</Badge>}
                      {!f.isActive && <Badge>Archivado</Badge>}
                      {f.allergenCodes.map((a) => (
                        <Badge key={a} tone="danger">
                          {ALLERGENS[a]}
                        </Badge>
                      ))}
                    </div>
                  )}
                  {f.portions.length > 0 && (
                    <p className="text-xs text-muted-foreground">{f.portions.map((p) => `${p.name} (${formatNumber(p.grams, 0)} g)`).join(', ')}</p>
                  )}
                  {manage && (
                    <Button variant="outline" size="sm" onClick={() => setForm({ food: f, copy: f.isPlatform })}>
                      {f.isPlatform ? 'Copiar' : 'Editar'}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Alimento</th>
                    <th className="px-3 py-3 font-semibold">Grupo</th>
                    <th className="px-3 py-3 text-right font-semibold">kcal</th>
                    <th className="px-3 py-3 text-right font-semibold">Prot.</th>
                    <th className="px-3 py-3 text-right font-semibold">Carb.</th>
                    <th className="px-3 py-3 text-right font-semibold">Grasa</th>
                    <th className="px-3 py-3 font-semibold">Medidas</th>
                    {manage && <th className="px-5 py-3" />}
                  </tr>
                </thead>
                <tbody>
                  {foods.map((f) => (
                    <tr key={f.id} className="border-t align-top transition-colors hover:bg-muted/40">
                      <td className="px-5 py-3">
                        <span className="font-semibold">{f.name}</span>
                        {f.brand && <span className="text-muted-foreground"> · {f.brand}</span>}
                        <div className="mt-1 flex flex-wrap gap-1">
                          {!f.isPlatform && <Badge tone="primary">Propio</Badge>}
                          {!f.isActive && <Badge>Archivado</Badge>}
                          {f.allergenCodes.map((a) => (
                            <Badge key={a} tone="danger">
                              {ALLERGENS[a]}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-3">{groupLabel(f.groupCode)}</td>
                      <td className="px-3 py-3 text-right text-base font-bold tabular-nums">{f.kcal100g != null ? formatNumber(f.kcal100g, 0) : '—'}</td>
                      <td className="px-3 py-3 text-right">{f.protein100g != null ? formatNumber(f.protein100g) : '—'}</td>
                      <td className="px-3 py-3 text-right">{f.carbs100g != null ? formatNumber(f.carbs100g) : '—'}</td>
                      <td className="px-3 py-3 text-right">{f.fat100g != null ? formatNumber(f.fat100g) : '—'}</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">
                        {f.portions.map((p) => `${p.name} (${formatNumber(p.grams, 0)} g)`).join(', ')}
                      </td>
                      {manage && (
                        <td className="px-5 py-3 text-right">
                          <Button variant="ghost" size="sm" onClick={() => setForm({ food: f, copy: f.isPlatform })}>
                            {f.isPlatform ? 'Copiar' : 'Editar'}
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {foods.length > 0 && (
          <PanelFooter>
            <span>
              Valores por cada 100 g · {foods.length === 1 ? '1 alimento' : `${foods.length} alimentos`}
              {list.hasNextPage ? ' mostrados' : ''}
            </span>
            {list.hasNextPage && (
              <Button variant="outline" size="sm" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
                {list.isFetchingNextPage ? 'Cargando…' : 'Ver más'}
              </Button>
            )}
          </PanelFooter>
        )}
      </DataPanel>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Formulario de un alimento propio
// -----------------------------------------------------------------------------

interface PortionDraft {
  key: string;
  id?: string;
  name: string;
  grams: string;
  isDefault: boolean;
}

let seq = 0;

function FoodForm({ food, copy, onDone }: { food: Food | null; copy: boolean; onDone: () => void }) {
  const qc = useQueryClient();
  const editing = !!food && !copy;
  const [v, setV] = useState({
    name: food ? (copy ? `${food.name} (propio)` : food.name) : '',
    groupCode: (food?.groupCode ?? '') as FoodGroupCode | '',
    brand: food?.brand ?? '',
    kcal100g: str(food?.kcal100g),
    protein100g: str(food?.protein100g),
    carbs100g: str(food?.carbs100g),
    fat100g: str(food?.fat100g),
    fiber100g: str(food?.fiber100g),
    sugar100g: str(food?.sugar100g),
    sodiumMg100g: str(food?.sodiumMg100g),
    isActive: food?.isActive ?? true,
  });
  const [allergens, setAllergens] = useState<Set<Allergen>>(new Set(food?.allergenCodes ?? []));
  const [portions, setPortions] = useState<PortionDraft[]>(
    (food?.portions ?? []).map((p) => ({ key: `p${++seq}`, id: editing ? p.id : undefined, name: p.name, grams: str(p.grams), isDefault: p.isDefault })),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: (body: unknown) => (editing ? api<Food>(`/foods/${food!.id}`, { method: 'PATCH', body }) : api<Food>('/foods', { method: 'POST', body })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: nutritionKeys.foods });
      onDone();
    },
    onError: (err) => setErrors(fieldErrorsOf(err)),
  });

  const submit = () => {
    const body = {
      ...v,
      groupCode: v.groupCode || null,
      allergenCodes: [...allergens],
      portions: portions.map((p) => ({ id: p.id, name: p.name, grams: p.grams, isDefault: p.isDefault })),
    };
    const parsed = foodInputSchema.safeParse(body);
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  };

  const num = (key: keyof typeof v, label: string) => (
    <FormField id={`food-${key}`} label={label} error={errors[key]}>
      <Input
        id={`food-${key}`}
        inputMode="decimal"
        value={String(v[key])}
        onChange={(e) => setV({ ...v, [key]: e.target.value })}
        aria-invalid={!!errors[key]}
      />
    </FormField>
  );

  return (
    <div className="space-y-6">
      <PageHeader title={editing ? `Editar ${food!.name}` : copy ? 'Copiar como alimento propio' : 'Nuevo alimento'} />
      {copy && <Alert tone="info">Los alimentos de la plataforma no se editan. Se crea una copia propia que solo ve tu equipo.</Alert>}
      {save.error && Object.keys(errors).length === 0 && <Alert>{save.error.message}</Alert>}
      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-2">
          <FormField id="food-name" label="Nombre" error={errors.name}>
            <Input id="food-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} aria-invalid={!!errors.name} />
          </FormField>
          <FormField id="food-brand" label="Marca (opcional)" error={errors.brand}>
            <Input id="food-brand" value={v.brand} onChange={(e) => setV({ ...v, brand: e.target.value })} />
          </FormField>
          <FormField id="food-group" label="Grupo de intercambio" error={errors.groupCode}>
            <Select id="food-group" value={v.groupCode} onChange={(e) => setV({ ...v, groupCode: e.target.value as FoodGroupCode | '' })}>
              <option value="">Sin grupo</option>
              {FOOD_GROUP_CODES.map((c) => (
                <option key={c} value={c}>
                  {FOOD_GROUP_LABELS[c]}
                </option>
              ))}
            </Select>
          </FormField>
          {editing && (
            <label className="flex items-center gap-2 self-end text-sm">
              <input type="checkbox" checked={v.isActive} onChange={(e) => setV({ ...v, isActive: e.target.checked })} />
              Disponible para planes nuevos
            </label>
          )}
          <div className="sm:col-span-2">
            <p className="mb-2 text-sm font-medium">Composición por 100 g</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {num('kcal100g', 'Energía (kcal)')}
              {num('protein100g', 'Proteína (g)')}
              {num('carbs100g', 'Carbohidratos (g)')}
              {num('fat100g', 'Grasa (g)')}
              {num('fiber100g', 'Fibra (g)')}
              {num('sugar100g', 'Azúcares (g)')}
              {num('sodiumMg100g', 'Sodio (mg)')}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Alérgenos</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-3">
          {(Object.keys(ALLERGENS) as Allergen[]).map((a) => (
            <label key={a} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={allergens.has(a)}
                onChange={(e) => {
                  const next = new Set(allergens);
                  if (e.target.checked) next.add(a);
                  else next.delete(a);
                  setAllergens(next);
                }}
              />
              {ALLERGENS[a]}
            </label>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Medidas caseras</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {errors.portions && <Alert>{errors.portions}</Alert>}
          {portions.length === 0 && <p className="text-sm text-muted-foreground">Sin medidas: en el plan se indica en gramos.</p>}
          {portions.map((p, i) => (
            <div key={p.key} className="grid items-end gap-2 sm:grid-cols-[1fr_8rem_auto_auto]">
              <FormField id={`portion-${i}-name`} label="Medida" error={errors[`portions.${i}.name`]}>
                <Input
                  id={`portion-${i}-name`}
                  placeholder="1 taza"
                  value={p.name}
                  onChange={(e) => setPortions(portions.map((x) => (x.key === p.key ? { ...x, name: e.target.value } : x)))}
                />
              </FormField>
              <FormField id={`portion-${i}-grams`} label="Gramos" error={errors[`portions.${i}.grams`]}>
                <Input
                  id={`portion-${i}-grams`}
                  inputMode="decimal"
                  value={p.grams}
                  onChange={(e) => setPortions(portions.map((x) => (x.key === p.key ? { ...x, grams: e.target.value } : x)))}
                />
              </FormField>
              <label className="flex h-11 items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="default-portion"
                  checked={p.isDefault}
                  onChange={() => setPortions(portions.map((x) => ({ ...x, isDefault: x.key === p.key })))}
                />
                Principal
              </label>
              <Button variant="ghost" size="sm" className="h-11" onClick={() => setPortions(portions.filter((x) => x.key !== p.key))}>
                Quitar
              </Button>
            </div>
          ))}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPortions([...portions, { key: `p${++seq}`, name: '', grams: '', isDefault: portions.length === 0 }])}
          >
            Agregar medida
          </Button>
        </CardContent>
      </Card>

      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone}>
          Cancelar
        </Button>
        <Button disabled={save.isPending} onClick={submit}>
          {save.isPending ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear alimento'}
        </Button>
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Valores de intercambio por grupo
// -----------------------------------------------------------------------------

function ExchangeValuesCard() {
  const groups = useFoodGroups();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Valores de intercambio</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Lo que aporta una porción de cada grupo. Vienen de la tabla de la plataforma; si tu equipo usa otra tabla, ajustalos aquí y se aplican a los cálculos
          de tu organización.
        </p>
        {groups.error && <Alert>{groups.error.message}</Alert>}
        {groups.data?.map((g) => (
          <GroupRow key={`${g.code}-${g.isPlatform}`} group={g} />
        ))}
      </CardContent>
    </Card>
  );
}

function GroupRow({ group }: { group: FoodGroup }) {
  const qc = useQueryClient();
  const [v, setV] = useState({
    exchangeKcal: str(group.exchangeKcal),
    exchangeProteinG: str(group.exchangeProteinG),
    exchangeCarbsG: str(group.exchangeCarbsG),
    exchangeFatG: str(group.exchangeFatG),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (body: unknown) => api<FoodGroup>(`/food-groups/${group.code}`, { method: 'PUT', body }),
    onSuccess: () => {
      setSaved(true);
      qc.invalidateQueries({ queryKey: nutritionKeys.groups });
    },
    onError: (err) => setErrors(fieldErrorsOf(err)),
  });
  const field = (key: keyof typeof v, label: string) => (
    <FormField id={`g-${group.code}-${key}`} label={label} error={errors[key]}>
      <Input
        id={`g-${group.code}-${key}`}
        inputMode="decimal"
        value={v[key]}
        onChange={(e) => {
          setSaved(false);
          setV({ ...v, [key]: e.target.value });
        }}
      />
    </FormField>
  );
  return (
    <div className="grid items-end gap-2 border-t pt-3 sm:grid-cols-[10rem_repeat(4,1fr)_auto]">
      <p className="pb-2 font-medium">
        {group.name}
        {!group.isPlatform && <span className="block text-xs font-normal text-muted-foreground">Ajustado</span>}
      </p>
      {field('exchangeKcal', 'kcal')}
      {field('exchangeProteinG', 'Prot. (g)')}
      {field('exchangeCarbsG', 'Carb. (g)')}
      {field('exchangeFatG', 'Grasa (g)')}
      <Button
        variant="outline"
        disabled={save.isPending}
        onClick={() => {
          const parsed = foodGroupUpdateSchema.safeParse(v);
          if (!parsed.success) return setErrors(zodFieldErrors(parsed.error));
          setErrors({});
          save.mutate(parsed.data);
        }}
      >
        {saved ? 'Guardado' : 'Guardar'}
      </Button>
    </div>
  );
}
