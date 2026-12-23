import { type CustomFieldDefinition, type CustomFieldInput, customFieldInputSchema, type CustomFieldType, CUSTOM_FIELD_TYPE_LABELS, suggestSlug } from '@sn/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AlignLeft, Calendar, Eye, Hash, List, ListChecks, type LucideIcon, Plus, SlidersHorizontal, ToggleLeft, Type } from 'lucide-react';
import { EmptyState } from '@/components/empty-state';
import { FormField } from '@/components/form-field';
import { celebrate } from '@/components/form/celebrate';
import { ChoiceTiles, SwitchField } from '@/components/form/choices';
import { FormBlock, FormSheet } from '@/components/form/form-sheet';
import { CustomFieldInputs } from '@/features/clients/custom-field-inputs';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { api, fieldErrorsOf } from '@/lib/api';
import { zodFieldErrors } from '@/lib/zod-errors';

/** Campos propios del expediente del cliente (los que cada profesional quiera registrar). */
const ENTITIES = {
  client: { label: 'Datos del cliente', hint: 'Aparecen en la ficha de cada cliente, en “Datos adicionales”.' },
  client_intake: { label: 'Objetivos y hábitos', hint: 'Aparecen en el expediente, en “Objetivos y hábitos”.' },
  consultation: { label: 'Consultas', hint: 'Aparecen en cada consulta.' },
} as const;
type Entity = keyof typeof ENTITIES;

const TYPE_ICON: Partial<Record<CustomFieldType, LucideIcon>> = {
  text: Type,
  long_text: AlignLeft,
  number: Hash,
  date: Calendar,
  boolean: ToggleLeft,
  select: List,
  multiselect: ListChecks,
};

export function CustomFieldsSettingsPage() {
  const qc = useQueryClient();
  const [entity, setEntity] = useState<Entity>('client');
  const fields = useQuery({
    queryKey: ['custom-fields', entity, 'all'],
    queryFn: () => api<CustomFieldDefinition[]>(`/custom-fields?entity=${entity}&archived=true`),
  });
  const [adding, setAdding] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['custom-fields'] });
  const toggle = useMutation({
    mutationFn: (f: CustomFieldDefinition) => api<CustomFieldDefinition>(`/custom-fields/${f.id}`, { method: 'PATCH', body: { archived: !f.archivedAt } }),
    onSuccess: refresh,
  });

  const picker = (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Parte del expediente">
      {(Object.keys(ENTITIES) as Entity[]).map((e) => (
        <Button key={e} size="sm" variant={e === entity ? 'default' : 'outline'} aria-pressed={e === entity} onClick={() => setEntity(e)}>
          {ENTITIES[e].label}
        </Button>
      ))}
    </div>
  );
  if (fields.isPending) return picker;
  if (fields.error) return <Alert>{fields.error.message}</Alert>;

  return (
    <div className="space-y-4">
      {picker}
      <p className="text-sm text-muted-foreground">{ENTITIES[entity].hint} Un campo archivado deja de pedirse pero sus datos se conservan.</p>
      {toggle.error && <Alert>{toggle.error.message}</Alert>}
      {adding && (
        <NewFieldForm
          entity={entity}
          onDone={() => {
            setAdding(false);
            refresh();
          }}
        />
      )}
      <div className="flex justify-end">
        <Button onClick={() => setAdding(true)}>
          <Plus className="size-4" aria-hidden />
          Nuevo campo
        </Button>
      </div>
      {fields.data.length === 0 ? (
        <EmptyState icon={SlidersHorizontal} title="Todavía no hay campos propios" description="Agregá lo que tu clínica quiera anotar y el sistema no pide." />
      ) : (
        <Card className="divide-y">
          {fields.data.map((f) => (
            <div key={f.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {f.label} {f.isRequired && <Badge tone="accent">Obligatorio</Badge>} {f.archivedAt && <Badge tone="danger">Archivado</Badge>}
                </p>
                <p className="truncate text-sm text-muted-foreground">
                  {CUSTOM_FIELD_TYPE_LABELS[f.fieldType]}
                  {f.options?.length ? ` · ${f.options.join(', ')}` : ''}
                  {f.unit ? ` · ${f.unit}` : ''}
                </p>
              </div>
              <Button size="sm" variant="outline" disabled={toggle.isPending} onClick={() => toggle.mutate(f)}>
                {f.archivedAt ? 'Restaurar' : 'Archivar'}
              </Button>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

function NewFieldForm({ entity, onDone }: { entity: Entity; onDone: () => void }) {
  const [label, setLabel] = useState('');
  const [fieldType, setFieldType] = useState<CustomFieldType>('text');
  const [options, setOptions] = useState('');
  const [unit, setUnit] = useState('');
  const [isRequired, setIsRequired] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useMutation({
    mutationFn: (input: CustomFieldInput) => api<CustomFieldDefinition>('/custom-fields', { method: 'POST', body: input }),
    onSuccess: (f) => {
      celebrate({ title: 'Campo creado', description: `«${f.label}» ya aparece en ${ENTITIES[entity].label.toLowerCase()}.` });
      onDone();
    },
    onError: (err) => setErrors(fieldErrorsOf(err)),
  });
  const withOptions = fieldType === 'select' || fieldType === 'multiselect';

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const key = suggestSlug(label).replace(/-/g, '_').replace(/^[^a-z]+/, '') || 'campo';
    const parsed = customFieldInputSchema.safeParse({
      entity,
      key,
      label,
      fieldType,
      options: withOptions ? options.split(',').map((o) => o.trim()).filter(Boolean) : null,
      unit: fieldType === 'number' ? unit || null : null,
      isRequired,
    });
    if (!parsed.success) return setErrors(zodFieldErrors(parsed.error));
    setErrors({});
    create.mutate(parsed.data);
  }

  const [preview, setPreview] = useState<Record<string, unknown>>({});
  const previewDef: CustomFieldDefinition = {
    id: 'vista',
    entity,
    key: 'vista',
    label: label || 'Tu campo nuevo',
    fieldType,
    options: withOptions ? options.split(',').map((o) => o.trim()).filter(Boolean) : null,
    unit: fieldType === 'number' ? unit || null : null,
    isRequired,
    section: null,
    sortOrder: 0,
    archivedAt: null,
  };

  return (
    <FormSheet
      onClose={onDone}
      onSubmit={submit}
      icon={SlidersHorizontal}
      tone="bg-violet-soft text-violet-soft-foreground"
      eyebrow={`Campos propios · ${ENTITIES[entity].label}`}
      title="Nuevo campo"
      description={ENTITIES[entity].hint}
      pending={create.isPending}
      error={create.error?.message}
      submitLabel="Crear campo"
    >
      <FormField id="cf-label" label="Etiqueta" error={errors.label ?? errors.key}>
        <Input id="cf-label" autoFocus placeholder="Objetivo principal" value={label} onChange={(e) => setLabel(e.target.value)} />
      </FormField>
      <FormField id="cf-type" label="Tipo" group error={errors.fieldType}>
        <ChoiceTiles
          name="cf-type"
          size="sm"
          options={(Object.keys(CUSTOM_FIELD_TYPE_LABELS) as CustomFieldType[]).map((t) => ({ value: t, label: CUSTOM_FIELD_TYPE_LABELS[t], icon: TYPE_ICON[t] ?? Type, tone: 'bg-violet-soft text-violet-soft-foreground' }))}
          value={fieldType}
          onChange={setFieldType}
        />
      </FormField>
      {withOptions && (
        <FormField id="cf-options" label="Opciones" hint="Separadas por coma." error={errors.options}>
          <Input id="cf-options" placeholder="Bajar de peso, Ganar masa muscular" value={options} onChange={(e) => setOptions(e.target.value)} />
        </FormField>
      )}
      {fieldType === 'number' && (
        <FormField id="cf-unit" label="Unidad (opcional)" error={errors.unit}>
          <Input id="cf-unit" placeholder="horas" value={unit} onChange={(e) => setUnit(e.target.value)} />
        </FormField>
      )}
      <SwitchField id="cf-required" label="Obligatorio" description="Se pide al crear o editar." checked={isRequired} onChange={setIsRequired} />
      <FormBlock title="Así se verá" icon={Eye}>
        <div className="rounded-xl border border-dashed bg-muted/30 p-4">
          <CustomFieldInputs definitions={[previewDef]} values={preview} errors={{}} onChange={(k, v) => setPreview((p) => ({ ...p, [k]: v }))} />
        </div>
      </FormBlock>
    </FormSheet>
  );
}
