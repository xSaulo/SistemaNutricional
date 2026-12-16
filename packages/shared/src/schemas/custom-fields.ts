import { z } from 'zod';

export const customFieldEntitySchema = z.enum(['client', 'client_intake', 'consultation', 'measurement_session']);
export type CustomFieldEntity = z.infer<typeof customFieldEntitySchema>;

export const customFieldTypeSchema = z.enum(['text', 'long_text', 'number', 'date', 'boolean', 'select', 'multiselect']);
export type CustomFieldType = z.infer<typeof customFieldTypeSchema>;

export const CUSTOM_FIELD_TYPE_LABELS: Record<CustomFieldType, string> = {
  text: 'Texto corto',
  long_text: 'Texto largo',
  number: 'Número',
  date: 'Fecha',
  boolean: 'Sí / No',
  select: 'Lista (una opción)',
  multiselect: 'Lista (varias opciones)',
};

export interface CustomFieldDefinition {
  id: string;
  entity: CustomFieldEntity;
  key: string;
  label: string;
  fieldType: CustomFieldType;
  options: string[] | null;
  unit: string | null;
  isRequired: boolean;
  section: string | null;
  sortOrder: number;
  archivedAt: string | null;
}

export const customFieldInputSchema = z
  .object({
    entity: customFieldEntitySchema.default('client'),
    key: z
      .string({ error: 'Escribí una clave.' })
      .trim()
      .regex(/^[a-z][a-z0-9_]{0,62}$/, { error: 'La clave usa minúsculas, números y guion bajo, y empieza con letra.' }),
    label: z.string({ error: 'Escribí la etiqueta.' }).trim().min(1, { error: 'Escribí la etiqueta.' }).max(80),
    fieldType: customFieldTypeSchema,
    options: z.array(z.string().trim().min(1).max(80)).max(50).nullable().optional(),
    unit: z.string().trim().max(20).nullable().optional(),
    isRequired: z.boolean().default(false),
    section: z.string().trim().max(60).nullable().optional(),
    sortOrder: z.number().int().min(0).max(999).default(0),
  })
  .refine((v) => !['select', 'multiselect'].includes(v.fieldType) || (v.options?.length ?? 0) > 0, {
    error: 'Agregá al menos una opción.',
    path: ['options'],
  });
export type CustomFieldInput = z.infer<typeof customFieldInputSchema>;

/** La clave no se cambia después de crear el campo (los valores guardados la usan). */
export const customFieldUpdateSchema = z.object({
  label: z.string().trim().min(1).max(80).optional(),
  options: z.array(z.string().trim().min(1).max(80)).max(50).nullable().optional(),
  unit: z.string().trim().max(20).nullable().optional(),
  isRequired: z.boolean().optional(),
  section: z.string().trim().max(60).nullable().optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
  archived: z.boolean().optional(),
});
export type CustomFieldUpdate = z.infer<typeof customFieldUpdateSchema>;

type FieldDef = Pick<CustomFieldDefinition, 'key' | 'label' | 'fieldType' | 'options' | 'isRequired'>;

function isEmpty(v: unknown): boolean {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
}

/**
 * Valida y limpia los valores de los campos propios contra sus definiciones.
 * La usan la API (fuente de verdad) y los formularios. Las claves que no
 * tienen definición activa se descartan. Devuelve los valores limpios o los
 * errores por clave.
 */
export function validateCustomFields(
  defs: readonly FieldDef[],
  values: Record<string, unknown> | null | undefined,
  options: { partial?: boolean } = {},
): { ok: true; values: Record<string, unknown> } | { ok: false; errors: Record<string, string> } {
  const input = values ?? {};
  const out: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const def of defs) {
    const present = Object.prototype.hasOwnProperty.call(input, def.key);
    if (options.partial && !present) continue;
    const raw = input[def.key];
    if (isEmpty(raw)) {
      if (def.isRequired) errors[def.key] = `${def.label} es obligatorio.`;
      continue;
    }
    switch (def.fieldType) {
      case 'text':
      case 'long_text': {
        if (typeof raw !== 'string') errors[def.key] = `${def.label} debe ser texto.`;
        else if (raw.length > (def.fieldType === 'text' ? 200 : 4000)) errors[def.key] = `${def.label} es demasiado largo.`;
        else out[def.key] = raw.trim();
        break;
      }
      case 'number': {
        const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.replace(',', '.')) : NaN;
        if (!Number.isFinite(n)) errors[def.key] = `${def.label} debe ser un número.`;
        else out[def.key] = n;
        break;
      }
      case 'date': {
        if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(`${raw}T00:00:00Z`))) {
          errors[def.key] = `${def.label} debe ser una fecha.`;
        } else out[def.key] = raw;
        break;
      }
      case 'boolean': {
        if (typeof raw === 'boolean') out[def.key] = raw;
        else if (raw === 'true' || raw === 'false') out[def.key] = raw === 'true';
        else errors[def.key] = `${def.label} debe ser sí o no.`;
        break;
      }
      case 'select': {
        if (typeof raw !== 'string' || !(def.options ?? []).includes(raw)) errors[def.key] = `Elegí una opción de ${def.label}.`;
        else out[def.key] = raw;
        break;
      }
      case 'multiselect': {
        const list = Array.isArray(raw) ? raw : [raw];
        if (!list.every((x) => typeof x === 'string' && (def.options ?? []).includes(x))) {
          errors[def.key] = `Elegí opciones válidas de ${def.label}.`;
        } else out[def.key] = [...new Set(list as string[])];
        break;
      }
    }
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, values: out };
}
