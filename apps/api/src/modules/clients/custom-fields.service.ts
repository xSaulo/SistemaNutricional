import { HttpStatus, Injectable } from '@nestjs/common';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { CustomFieldDefinition, CustomFieldEntity, CustomFieldInput, CustomFieldUpdate, ERROR_CODES, validateCustomFields } from '@sn/shared';
import { ApiError } from '../../common/http/api-error';
import { isUniqueViolation } from '../../common/http/db-errors';
import { DatabaseService } from '../../database/database.service';
import { customFieldDefinitions } from '../../database/schema';

const columns = {
  id: customFieldDefinitions.id,
  entity: customFieldDefinitions.entity,
  key: customFieldDefinitions.key,
  label: customFieldDefinitions.label,
  fieldType: customFieldDefinitions.fieldType,
  options: customFieldDefinitions.options,
  unit: customFieldDefinitions.unit,
  isRequired: customFieldDefinitions.isRequired,
  section: customFieldDefinitions.section,
  sortOrder: customFieldDefinitions.sortOrder,
  archivedAt: customFieldDefinitions.archivedAt,
};

type Row = { [K in keyof typeof columns]: unknown } & { archivedAt: Date | null };

function toDto(r: Row): CustomFieldDefinition {
  return { ...(r as unknown as CustomFieldDefinition), archivedAt: r.archivedAt?.toISOString() ?? null };
}

/** Campos propios del expediente que define cada organización. Los valores viven en custom_fields (JSONB). */
@Injectable()
export class CustomFieldsService {
  constructor(private readonly db: DatabaseService) {}

  async list(orgId: string, entity: CustomFieldEntity | undefined, includeArchived: boolean): Promise<CustomFieldDefinition[]> {
    const rows = await this.db
      .tx()
      .select(columns)
      .from(customFieldDefinitions)
      .where(
        and(
          eq(customFieldDefinitions.organizationId, orgId),
          entity ? eq(customFieldDefinitions.entity, entity) : undefined,
          includeArchived ? undefined : isNull(customFieldDefinitions.archivedAt),
        ),
      )
      .orderBy(asc(customFieldDefinitions.entity), asc(customFieldDefinitions.sortOrder), asc(customFieldDefinitions.label));
    return rows.map(toDto);
  }

  activeDefinitions(orgId: string, entity: CustomFieldEntity): Promise<CustomFieldDefinition[]> {
    return this.list(orgId, entity, false);
  }

  /**
   * Valida los valores de campos propios contra las definiciones activas.
   * Sin existing, el conjunto es completo (alta) y exige los obligatorios.
   * Con existing, es un cambio parcial: mezcla y una clave vacía borra el valor.
   */
  async clean(
    orgId: string,
    entity: CustomFieldEntity,
    values: Record<string, unknown> | undefined,
    existing?: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const defs = await this.activeDefinitions(orgId, entity);
    const partial = existing !== undefined;
    const result = validateCustomFields(defs, values, { partial });
    if (!result.ok) {
      const fields = Object.fromEntries(Object.entries(result.errors).map(([k, v]) => [`customFields.${k}`, v]));
      throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Revisá los datos marcados.', fields);
    }
    if (!partial) return result.values;
    const merged: Record<string, unknown> = { ...existing, ...result.values };
    for (const def of defs) {
      if (values && Object.prototype.hasOwnProperty.call(values, def.key) && !(def.key in result.values)) delete merged[def.key];
    }
    return merged;
  }

  async create(orgId: string, input: CustomFieldInput): Promise<CustomFieldDefinition> {
    const usesOptions = input.fieldType === 'select' || input.fieldType === 'multiselect';
    try {
      const [row] = await this.db
        .tx()
        .transaction(async (sp) =>
          sp
            .insert(customFieldDefinitions)
            .values({
              organizationId: orgId,
              entity: input.entity,
              key: input.key,
              label: input.label,
              fieldType: input.fieldType,
              options: usesOptions ? (input.options ?? []) : null,
              unit: input.unit ?? null,
              isRequired: input.isRequired,
              section: input.section ?? null,
              sortOrder: input.sortOrder,
            })
            .returning(columns),
        );
      return toDto(row!);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Ya hay un campo con esa clave.', { key: 'Ya hay un campo con esa clave.' });
      }
      throw err;
    }
  }

  async update(orgId: string, id: string, input: CustomFieldUpdate): Promise<CustomFieldDefinition> {
    const [current] = await this.db
      .tx()
      .select(columns)
      .from(customFieldDefinitions)
      .where(and(eq(customFieldDefinitions.organizationId, orgId), eq(customFieldDefinitions.id, id)))
      .limit(1);
    if (!current) throw ApiError.notFound('No encontramos ese campo.');
    const usesOptions = current.fieldType === 'select' || current.fieldType === 'multiselect';
    if (usesOptions && input.options !== undefined && !(input.options?.length)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Revisá los datos marcados.', { options: 'Agregá al menos una opción.' });
    }
    const set: Record<string, unknown> = {};
    if (input.label !== undefined) set.label = input.label;
    if (input.options !== undefined && usesOptions) set.options = input.options;
    if (input.unit !== undefined) set.unit = input.unit;
    if (input.isRequired !== undefined) set.isRequired = input.isRequired;
    if (input.section !== undefined) set.section = input.section;
    if (input.sortOrder !== undefined) set.sortOrder = input.sortOrder;
    if (input.archived !== undefined) set.archivedAt = input.archived ? sql`now()` : null;
    if (!Object.keys(set).length) return toDto(current);
    const [row] = await this.db
      .tx()
      .update(customFieldDefinitions)
      .set(set)
      .where(and(eq(customFieldDefinitions.organizationId, orgId), eq(customFieldDefinitions.id, id)))
      .returning(columns);
    return toDto(row!);
  }
}
