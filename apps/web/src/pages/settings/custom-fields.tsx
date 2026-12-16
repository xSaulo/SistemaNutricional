import { type CustomFieldDefinition, type CustomFieldInput, customFieldInputSchema, type CustomFieldType, CUSTOM_FIELD_TYPE_LABELS, suggestSlug } from '@sn/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { api, fieldErrorsOf } from '@/lib/api';
import { zodFieldErrors } from '@/lib/zod-errors';

/** Campos propios del expediente del cliente (los que cada profesional quiera registrar). */
const ENTITIES = {
  client: { label: 'Datos del cliente', hint: 'Aparecen en la ficha de cada cliente, en “Datos adicionales”.' },
  client_intake: { label: 'Objetivos y hábitos', hint: 'Aparecen en el expediente, en “Objetivos y hábitos”.' },
  consultation: { label: 'Consultas', hint: 'Aparecen en cada consulta.' },
} as const;
type Entity = keyof typeof ENTITIES;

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
      {adding ? (
        <NewFieldForm
          entity={entity}
          onDone={() => {
            setAdding(false);
            refresh();
          }}
        />
      ) : (
        <div className="flex justify-end">
          <Button onClick={() => setAdding(true)}>Nuevo campo</Button>
        </div>
      )}
      {fields.data.length === 0 ? (
        <Card className="p-6 text-center text-muted-foreground">Todavía no hay campos propios.</Card>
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
    onSuccess: onDone,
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

  return (
    <Card>
      <CardHeader>
        <CardTitle>Nuevo campo</CardTitle>
      </CardHeader>
      <CardContent>
        <form className="grid gap-4 sm:grid-cols-2" noValidate onSubmit={submit}>
          {create.error && <Alert className="sm:col-span-2">{create.error.message}</Alert>}
          <FormField id="cf-label" label="Etiqueta" error={errors.label ?? errors.key}>
            <Input id="cf-label" placeholder="Objetivo principal" value={label} onChange={(e) => setLabel(e.target.value)} />
          </FormField>
          <FormField id="cf-type" label="Tipo" error={errors.fieldType}>
            <Select id="cf-type" value={fieldType} onChange={(e) => setFieldType(e.target.value as CustomFieldType)}>
              {(Object.entries(CUSTOM_FIELD_TYPE_LABELS) as Array<[CustomFieldType, string]>).map(([t, l]) => (
                <option key={t} value={t}>
                  {l}
                </option>
              ))}
            </Select>
          </FormField>
          {withOptions && (
            <FormField id="cf-options" label="Opciones (separadas por coma)" error={errors.options}>
              <Input id="cf-options" placeholder="Bajar de peso, Ganar masa muscular" value={options} onChange={(e) => setOptions(e.target.value)} />
            </FormField>
          )}
          {fieldType === 'number' && (
            <FormField id="cf-unit" label="Unidad (opcional)" error={errors.unit}>
              <Input id="cf-unit" placeholder="horas" value={unit} onChange={(e) => setUnit(e.target.value)} />
            </FormField>
          )}
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" className="size-4 accent-primary" checked={isRequired} onChange={(e) => setIsRequired(e.target.checked)} />
            Obligatorio al crear o editar un cliente
          </label>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={onDone}>
              Cancelar
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? 'Guardando…' : 'Crear campo'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
