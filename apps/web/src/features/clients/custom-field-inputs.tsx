import type { CustomFieldDefinition } from '@sn/shared';
import { FormField } from '@/components/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

/** Formulario de los campos propios que cada organización define para el expediente. */
export function CustomFieldInputs({
  definitions,
  values,
  errors,
  onChange,
}: {
  definitions: CustomFieldDefinition[];
  values: Record<string, unknown>;
  errors: Record<string, string>;
  onChange: (key: string, value: unknown) => void;
}) {
  if (!definitions.length) return null;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {definitions.map((def) => {
        const id = `cf-${def.key}`;
        const value = values[def.key];
        const label = `${def.label}${def.unit ? ` (${def.unit})` : ''}${def.isRequired ? ' *' : ''}`;
        const error = errors[`customFields.${def.key}`] ?? errors[def.key];
        const common = { id, 'aria-invalid': !!error };
        let control;
        switch (def.fieldType) {
          case 'long_text':
            control = <Textarea {...common} value={String(value ?? '')} onChange={(e) => onChange(def.key, e.target.value)} />;
            break;
          case 'number':
            control = (
              <Input {...common} inputMode="decimal" value={value == null ? '' : String(value)} onChange={(e) => onChange(def.key, e.target.value)} />
            );
            break;
          case 'date':
            control = <Input {...common} type="date" value={String(value ?? '')} onChange={(e) => onChange(def.key, e.target.value)} />;
            break;
          case 'boolean':
            control = (
              <Select {...common} value={value === true ? 'true' : value === false ? 'false' : ''} onChange={(e) => onChange(def.key, e.target.value === '' ? null : e.target.value === 'true')}>
                <option value="">Sin indicar</option>
                <option value="true">Sí</option>
                <option value="false">No</option>
              </Select>
            );
            break;
          case 'select':
            control = (
              <Select {...common} value={String(value ?? '')} onChange={(e) => onChange(def.key, e.target.value)}>
                <option value="">Elegí una opción</option>
                {(def.options ?? []).map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </Select>
            );
            break;
          case 'multiselect': {
            const selected = Array.isArray(value) ? (value as string[]) : [];
            control = (
              <fieldset id={id} className="flex flex-wrap gap-x-4 gap-y-2 pt-1">
                {(def.options ?? []).map((o) => (
                  <label key={o} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={selected.includes(o)}
                      onChange={(e) => onChange(def.key, e.target.checked ? [...selected, o] : selected.filter((x) => x !== o))}
                    />
                    {o}
                  </label>
                ))}
              </fieldset>
            );
            break;
          }
          default:
            control = <Input {...common} value={String(value ?? '')} onChange={(e) => onChange(def.key, e.target.value)} />;
        }
        return (
          <div key={def.key} className={def.fieldType === 'long_text' || def.fieldType === 'multiselect' ? 'sm:col-span-2' : undefined}>
            <FormField id={id} label={label} error={error}>
              {control}
            </FormField>
          </div>
        );
      })}
    </div>
  );
}
