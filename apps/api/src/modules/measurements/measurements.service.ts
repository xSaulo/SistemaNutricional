import { HttpStatus, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import {
  ageAt,
  type BmrFormula,
  computeDerived,
  ERROR_CODES,
  FORMULA_SET_VERSION,
  LatestMetricValue,
  MeasurementInput,
  MeasurementListQuery,
  MeasurementSession,
  MeasurementUpdate,
  MeasurementValue,
  MetricCategory,
  MetricDefinition,
  type MetricChange,
  type MetricPoint,
  metricChange,
  type ClientMeasurementSummary,
  MetricSeries,
  Page,
  SeriesQuery,
} from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { DatabaseService } from '../../database/database.service';
import { ExportRow, forExport } from '../../database/export-rows';
import { measurementSessions, measurementValues, metricDefinitions } from '../../database/schema';
import { ClientsService } from '../clients/clients.service';
import { CustomFieldsService } from '../clients/custom-fields.service';
import { IamService } from '../iam/iam.service';
import { ConsultationsService } from '../records/consultations.service';
import { RecordsService } from '../records/records.service';

type SessionRow = typeof measurementSessions.$inferSelect;
type Catalog = { byCode: Map<string, MetricDefinition>; byId: Map<string, MetricDefinition> };

/** Puntos máximos por métrica en un gráfico. */
const SERIES_LIMIT = 500;
const DEFAULT_BMR: BmrFormula = 'mifflin_st_jeor';
const BMR_FORMULA_CODES: readonly string[] = ['mifflin_st_jeor', 'harris_benedict'];

function encodeCursor(r: SessionRow): string {
  return Buffer.from(JSON.stringify([r.measuredAt.toISOString(), r.id])).toString('base64url');
}

function decodeCursor(cursor: string): [string, string] | null {
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'string' && !Number.isNaN(Date.parse(v[0]))) {
      return v as [string, string];
    }
  } catch {
    // cursor dañado
  }
  return null;
}

const invalid = (fields: Record<string, string>) => new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Revisá los datos marcados.', fields);

/** Fórmula de GEB usada en una sesión, leída del valor guardado. */
function bmrFormulaOf(values: readonly MeasurementValue[]): BmrFormula | null {
  const code = values.find((v) => v.code === 'bmr')?.formulaCode;
  return code && BMR_FORMULA_CODES.includes(code) ? (code as BmrFormula) : null;
}

/**
 * Sesiones de medidas del cliente. Se guardan las medidas tomadas y, en la
 * misma transacción, los indicadores calculados con la fórmula usada en cada
 * uno. Las mediciones no se borran; cada corrección queda en la bitácora.
 */
@Injectable()
export class MeasurementsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly records: RecordsService,
    private readonly consultations: ConsultationsService,
    private readonly customFields: CustomFieldsService,
    private readonly iam: IamService,
  ) {}

  // ---------------------------------------------------------------------------
  // Catálogo
  // ---------------------------------------------------------------------------

  /** Métricas activas: las de la plataforma y las propias. Una propia con el mismo código reemplaza a la de la plataforma. */
  private async catalog(orgId: string): Promise<Catalog> {
    const rows = await this.db
      .tx()
      .select()
      .from(metricDefinitions)
      .where(and(eq(metricDefinitions.isActive, true), or(isNull(metricDefinitions.organizationId), eq(metricDefinitions.organizationId, orgId))))
      .orderBy(asc(metricDefinitions.displayOrder), asc(metricDefinitions.name));
    const byCode = new Map<string, MetricDefinition>();
    for (const r of rows) {
      const isPlatform = r.organizationId === null;
      if (isPlatform && byCode.has(r.code)) continue;
      byCode.set(r.code, {
        id: r.id,
        code: r.code,
        name: r.name,
        category: r.category as MetricCategory,
        unit: r.unit,
        decimals: r.decimals,
        minValue: r.minValue ?? null,
        maxValue: r.maxValue ?? null,
        isCalculated: r.isCalculated,
        formulaCode: r.formulaCode ?? null,
        displayOrder: r.displayOrder,
        isPlatform,
      });
    }
    return { byCode, byId: new Map([...byCode.values()].map((m) => [m.id, m])) };
  }

  /** Exportación (módulo privacy): cada toma con sus valores, con el nombre y la unidad de cada medida. */
  async exportData(orgId: string, clientId: string): Promise<ExportRow[]> {
    const tx = this.db.tx();
    const sessions = await tx
      .select()
      .from(measurementSessions)
      .where(and(eq(measurementSessions.organizationId, orgId), eq(measurementSessions.clientId, clientId)))
      .orderBy(asc(measurementSessions.measuredAt));
    const values = await tx
      .select({ sessionId: measurementValues.sessionId, code: metricDefinitions.code, name: metricDefinitions.name, unit: metricDefinitions.unit, value: measurementValues.value, isCalculated: measurementValues.isCalculated, formulaCode: measurementValues.formulaCode })
      .from(measurementValues)
      .innerJoin(metricDefinitions, eq(metricDefinitions.id, measurementValues.metricId))
      .where(and(eq(measurementValues.organizationId, orgId), eq(measurementValues.clientId, clientId)));
    const bySession = new Map<string, ExportRow[]>();
    for (const { sessionId, ...v } of values) {
      const list = bySession.get(sessionId) ?? [];
      list.push(v);
      bySession.set(sessionId, list);
    }
    return forExport(sessions).map((s) => ({ ...s, values: bySession.get(s.id as string) ?? [] }));
  }

  async definitions(actor: Actor): Promise<MetricDefinition[]> {
    return [...(await this.catalog(actor.orgId)).byCode.values()];
  }

  /** Revisa que cada medida exista, no sea calculada y esté en su rango. */
  private checkMeasured(catalog: Catalog, values: Record<string, number | undefined>): void {
    const fields: Record<string, string> = {};
    for (const [code, value] of Object.entries(values)) {
      const def = catalog.byCode.get(code);
      if (!def) fields[`values.${code}`] = 'Esa medida no existe.';
      else if (def.isCalculated) fields[`values.${code}`] = 'Este valor se calcula solo.';
      else if (value !== undefined && def.minValue !== null && value < def.minValue)
        fields[`values.${code}`] = `Debe ser al menos ${def.minValue} ${def.unit}.`;
      else if (value !== undefined && def.maxValue !== null && value > def.maxValue)
        fields[`values.${code}`] = `Debe ser como máximo ${def.maxValue} ${def.unit}.`;
    }
    if (Object.keys(fields).length) throw invalid(fields);
  }

  private async checkConsultation(orgId: string, clientId: string, consultationId: string | null | undefined): Promise<void> {
    if (consultationId && !(await this.consultations.belongsTo(orgId, clientId, consultationId))) {
      throw invalid({ consultationId: 'Esa consulta no es de este cliente.' });
    }
  }

  /** Última talla anterior a la fecha, para el IMC y el GEB cuando hoy no se midió. Usa el índice de series. */
  private async lastHeight(orgId: string, clientId: string, catalog: Catalog, before: Date, excludeSession?: string): Promise<number | null> {
    const height = catalog.byCode.get('height');
    if (!height) return null;
    const conditions = [
      eq(measurementValues.organizationId, orgId),
      eq(measurementValues.clientId, clientId),
      eq(measurementValues.metricId, height.id),
      lt(measurementValues.measuredAt, before),
    ];
    if (excludeSession) conditions.push(sql`${measurementValues.sessionId} <> ${excludeSession}::uuid`);
    const [row] = await this.db
      .tx()
      .select({ value: measurementValues.value })
      .from(measurementValues)
      .where(and(...conditions))
      .orderBy(desc(measurementValues.measuredAt))
      .limit(1);
    return row?.value ?? null;
  }

  /** Calcula los indicadores de una sesión con los datos del cliente a esa fecha. */
  private async derive(
    actor: Actor,
    clientId: string,
    catalog: Catalog,
    measured: Record<string, number>,
    measuredAt: Date,
    bmrFormula: BmrFormula,
    sessionId?: string,
  ) {
    const profile = await this.clients.formulaProfile(actor, clientId);
    const [activityLevel, fallbackHeightCm] = await Promise.all([
      this.records.activityLevel(actor.orgId, clientId),
      measured.height === undefined ? this.lastHeight(actor.orgId, clientId, catalog, measuredAt, sessionId) : Promise.resolve(null),
    ]);
    const result = computeDerived({
      values: measured,
      sex: profile.sex,
      ageYears: profile.birthDate ? ageAt(profile.birthDate, measuredAt) : null,
      activityLevel,
      bmrFormula,
      fallbackHeightCm,
    });
    // Solo se guardan indicadores que están en el catálogo.
    return { ...result, values: result.values.filter((d) => catalog.byCode.get(d.code)?.isCalculated) };
  }

  // ---------------------------------------------------------------------------
  // Lectura
  // ---------------------------------------------------------------------------

  /** Valores de varias sesiones en una sola consulta. */
  private async valuesBySession(orgId: string, catalog: Catalog, sessionIds: string[]): Promise<Map<string, MeasurementValue[]>> {
    const out = new Map<string, MeasurementValue[]>(sessionIds.map((id) => [id, []]));
    if (sessionIds.length === 0) return out;
    const rows = await this.db
      .tx()
      .select({
        sessionId: measurementValues.sessionId,
        metricId: measurementValues.metricId,
        value: measurementValues.value,
        isCalculated: measurementValues.isCalculated,
        formulaCode: measurementValues.formulaCode,
      })
      .from(measurementValues)
      .where(and(eq(measurementValues.organizationId, orgId), inArray(measurementValues.sessionId, sessionIds)));
    for (const r of rows) {
      const def = catalog.byId.get(r.metricId);
      if (!def) continue; // métrica desactivada después
      out.get(r.sessionId)?.push({ code: def.code, value: r.value, isCalculated: r.isCalculated, formulaCode: r.formulaCode ?? null });
    }
    for (const list of out.values()) {
      list.sort((a, b) => (catalog.byCode.get(a.code)?.displayOrder ?? 0) - (catalog.byCode.get(b.code)?.displayOrder ?? 0));
    }
    return out;
  }

  private async toDtos(orgId: string, catalog: Catalog, rows: SessionRow[]): Promise<MeasurementSession[]> {
    const [values, names] = await Promise.all([
      this.valuesBySession(
        orgId,
        catalog,
        rows.map((r) => r.id),
      ),
      this.iam.namesByMembership(
        orgId,
        rows.map((r) => r.membershipId).filter((id): id is string => !!id),
      ),
    ]);
    return rows.map((r) => {
      const list = values.get(r.id) ?? [];
      return {
        id: r.id,
        measuredAt: r.measuredAt.toISOString(),
        source: r.source as MeasurementSession['source'],
        notes: r.notes ?? null,
        consultationId: r.consultationId ?? null,
        formulaSetVersion: r.formulaSetVersion,
        bmrFormula: bmrFormulaOf(list),
        values: list,
        customFields: r.customFields,
        professionalName: r.membershipId ? (names.get(r.membershipId) ?? 'Profesional') : null,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async list(actor: Actor, clientId: string, query: MeasurementListQuery): Promise<Page<MeasurementSession>> {
    await this.clients.assertAccess(actor, clientId);
    const conditions = [eq(measurementSessions.organizationId, actor.orgId), eq(measurementSessions.clientId, clientId)];
    if (query.cursor) {
      const c = decodeCursor(query.cursor);
      if (!c) throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'La página pedida no es válida.');
      conditions.push(sql`(${measurementSessions.measuredAt}, ${measurementSessions.id}) < (${c[0]}::timestamptz, ${c[1]}::uuid)`);
    }
    const rows = await this.db
      .tx()
      .select()
      .from(measurementSessions)
      .where(and(...conditions))
      .orderBy(desc(measurementSessions.measuredAt), desc(measurementSessions.id))
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    const catalog = await this.catalog(actor.orgId);
    return { items: await this.toDtos(actor.orgId, catalog, page), nextCursor: rows.length > query.limit && last ? encodeCursor(last) : null };
  }

  private async row(orgId: string, clientId: string, id: string): Promise<SessionRow> {
    const [row] = await this.db
      .tx()
      .select()
      .from(measurementSessions)
      .where(and(eq(measurementSessions.organizationId, orgId), eq(measurementSessions.clientId, clientId), eq(measurementSessions.id, id)))
      .limit(1);
    if (!row) throw ApiError.notFound('No encontramos esa medición.');
    return row;
  }

  async get(actor: Actor, clientId: string, id: string): Promise<MeasurementSession> {
    await this.clients.assertAccess(actor, clientId);
    const [dto] = await this.toDtos(actor.orgId, await this.catalog(actor.orgId), [await this.row(actor.orgId, clientId, id)]);
    return dto!;
  }

  /** Evolución de hasta 6 métricas, de la más vieja a la más reciente. Una consulta por métrica sobre el índice de series. */
  async series(actor: Actor, clientId: string, query: SeriesQuery): Promise<MetricSeries[]> {
    await this.clients.assertAccess(actor, clientId);
    const catalog = await this.catalog(actor.orgId);
    const unknown = query.metrics.filter((c) => !catalog.byCode.has(c));
    if (unknown.length) throw invalid({ metrics: `No existe: ${unknown.join(', ')}.` });
    return Promise.all(
      query.metrics.map(async (code) => {
        const conditions = [
          eq(measurementValues.organizationId, actor.orgId),
          eq(measurementValues.clientId, clientId),
          eq(measurementValues.metricId, catalog.byCode.get(code)!.id),
        ];
        if (query.from) conditions.push(gte(measurementValues.measuredAt, new Date(`${query.from}T00:00:00Z`)));
        const rows = await this.db
          .tx()
          .select({ measuredAt: measurementValues.measuredAt, value: measurementValues.value })
          .from(measurementValues)
          .where(and(...conditions))
          .orderBy(desc(measurementValues.measuredAt))
          .limit(SERIES_LIMIT);
        return { code, points: rows.reverse().map((r) => ({ measuredAt: r.measuredAt.toISOString(), value: r.value })) };
      }),
    );
  }

  /** Último valor de cada métrica (aunque venga de sesiones distintas). Una búsqueda en el índice por métrica. */
  async latest(actor: Actor, clientId: string): Promise<LatestMetricValue[]> {
    await this.clients.assertAccess(actor, clientId);
    const catalog = await this.catalog(actor.orgId);
    const ids = [...catalog.byId.keys()];
    if (ids.length === 0) return [];
    const result = await this.db.tx().execute<{ metric_id: string; measured_at: Date | string; value: string; formula_code: string | null }>(sql`
      SELECT m.id AS metric_id, v.measured_at, v.value, v.formula_code
        FROM unnest(string_to_array(${ids.join(',')}, ',')::uuid[]) AS m(id)
        CROSS JOIN LATERAL (
          SELECT mv.measured_at, mv.value, mv.formula_code
            FROM measurement_values mv
           WHERE mv.organization_id = ${actor.orgId}::uuid AND mv.client_id = ${clientId}::uuid AND mv.metric_id = m.id
           ORDER BY mv.measured_at DESC
           LIMIT 1
        ) v`);
    return result.rows
      .map((r) => ({
        code: catalog.byId.get(r.metric_id)!.code,
        value: Number(r.value),
        measuredAt: new Date(r.measured_at).toISOString(),
        formulaCode: r.formula_code,
      }))
      .sort((a, b) => catalog.byCode.get(a.code)!.displayOrder - catalog.byCode.get(b.code)!.displayOrder);
  }

  // ---------------------------------------------------------------------------
  // Reportes (los llama ReportsService, que ya revisó el acceso al cliente)
  // ---------------------------------------------------------------------------

  /**
   * Cada métrica al inicio y al final de [start, end) y los puntos de las que
   * llevan gráfico (D84). Inicio: el último valor antes del rango o, si no hay,
   * el primero dentro. Final: el último dentro. Salen solo las métricas con
   * algún valor dentro del rango. Tres búsquedas en el índice por métrica.
   */
  async progress(
    orgId: string,
    clientId: string,
    codes: readonly string[],
    chartCodes: readonly string[],
    start: Date,
    end: Date,
  ): Promise<{ metrics: MetricChange[]; series: MetricSeries[]; sessions: number }> {
    const catalog = await this.catalog(orgId);
    const defs = codes.map((c) => catalog.byCode.get(c)).filter((d): d is MetricDefinition => !!d);
    if (!defs.length) return { metrics: [], series: [], sessions: 0 };
    const value = (at: unknown, v: unknown): MetricPoint | null =>
      at === null || at === undefined ? null : { value: Number(v), measuredAt: new Date(at as string).toISOString() };
    const result = await this.db.tx().execute<{
      metric_id: string;
      b_at: string | null;
      b_v: string | null;
      f_at: string | null;
      f_v: string | null;
      l_at: string | null;
      l_v: string | null;
    }>(sql`
      SELECT m.id AS metric_id, b.measured_at AS b_at, b.value AS b_v, f.measured_at AS f_at, f.value AS f_v, l.measured_at AS l_at, l.value AS l_v
        FROM unnest(string_to_array(${defs.map((d) => d.id).join(',')}, ',')::uuid[]) AS m(id)
        LEFT JOIN LATERAL (
          SELECT measured_at, value FROM measurement_values
           WHERE organization_id = ${orgId}::uuid AND client_id = ${clientId}::uuid AND metric_id = m.id AND measured_at < ${start}
           ORDER BY measured_at DESC LIMIT 1) b ON true
        LEFT JOIN LATERAL (
          SELECT measured_at, value FROM measurement_values
           WHERE organization_id = ${orgId}::uuid AND client_id = ${clientId}::uuid AND metric_id = m.id
             AND measured_at >= ${start} AND measured_at < ${end}
           ORDER BY measured_at ASC LIMIT 1) f ON true
        LEFT JOIN LATERAL (
          SELECT measured_at, value FROM measurement_values
           WHERE organization_id = ${orgId}::uuid AND client_id = ${clientId}::uuid AND metric_id = m.id
             AND measured_at >= ${start} AND measured_at < ${end}
           ORDER BY measured_at DESC LIMIT 1) l ON true`);
    const byId = new Map(result.rows.map((r) => [r.metric_id, r]));
    const metrics: MetricChange[] = [];
    for (const d of defs) {
      const r = byId.get(d.id);
      const endPoint = r ? value(r.l_at, r.l_v) : null;
      if (!r || !endPoint) continue;
      const startPoint = value(r.b_at, r.b_v) ?? value(r.f_at, r.f_v);
      const distinct = startPoint && startPoint.measuredAt !== endPoint.measuredAt;
      metrics.push({
        code: d.code,
        name: d.name,
        unit: d.unit,
        decimals: d.decimals,
        start: startPoint,
        end: endPoint,
        change: distinct ? metricChange(startPoint.value, endPoint.value, d.decimals) : null,
      });
    }
    const withData = new Set(metrics.map((m) => m.code));
    const series = await Promise.all(
      chartCodes
        .filter((c) => withData.has(c))
        .map(async (code) => {
          const rows = await this.db
            .tx()
            .select({ measuredAt: measurementValues.measuredAt, value: measurementValues.value })
            .from(measurementValues)
            .where(
              and(
                eq(measurementValues.organizationId, orgId),
                eq(measurementValues.clientId, clientId),
                eq(measurementValues.metricId, catalog.byCode.get(code)!.id),
                gte(measurementValues.measuredAt, start),
                lt(measurementValues.measuredAt, end),
              ),
            )
            .orderBy(asc(measurementValues.measuredAt))
            .limit(SERIES_LIMIT);
          return { code, points: rows.map((p) => ({ measuredAt: p.measuredAt.toISOString(), value: p.value })) };
        }),
    );
    const [count] = await this.db
      .tx()
      .select({ n: sql<number>`count(*)::int` })
      .from(measurementSessions)
      .where(
        and(
          eq(measurementSessions.organizationId, orgId),
          eq(measurementSessions.clientId, clientId),
          gte(measurementSessions.measuredAt, start),
          lt(measurementSessions.measuredAt, end),
        ),
      );
    return { metrics, series, sessions: count?.n ?? 0 };
  }

  /**
   * Para el resumen de clientes, de una vez para toda la página: última
   * medición, último peso y cuánto cambió desde el inicio del período.
   */
  async summaries(orgId: string, clientIds: readonly string[], start: Date): Promise<Map<string, ClientMeasurementSummary>> {
    const out = new Map<string, ClientMeasurementSummary>();
    if (!clientIds.length) return out;
    const weight = (await this.catalog(orgId)).byCode.get('weight');
    const weightId = weight?.id ?? '00000000-0000-0000-0000-000000000000';
    const result = await this.db.tx().execute<{
      client_id: string;
      last_at: string | null;
      w_at: string | null;
      w_v: string | null;
      base_at: string | null;
      base_v: string | null;
    }>(sql`
      SELECT c.id AS client_id, s.measured_at AS last_at, w.measured_at AS w_at, w.value AS w_v,
             coalesce(b.measured_at, f.measured_at) AS base_at, coalesce(b.value, f.value) AS base_v
        FROM unnest(string_to_array(${clientIds.join(',')}, ',')::uuid[]) AS c(id)
        LEFT JOIN LATERAL (
          SELECT measured_at FROM measurement_sessions
           WHERE organization_id = ${orgId}::uuid AND client_id = c.id
           ORDER BY measured_at DESC LIMIT 1) s ON true
        LEFT JOIN LATERAL (
          SELECT measured_at, value FROM measurement_values
           WHERE organization_id = ${orgId}::uuid AND client_id = c.id AND metric_id = ${weightId}::uuid
           ORDER BY measured_at DESC LIMIT 1) w ON true
        LEFT JOIN LATERAL (
          SELECT measured_at, value FROM measurement_values
           WHERE organization_id = ${orgId}::uuid AND client_id = c.id AND metric_id = ${weightId}::uuid AND measured_at < ${start}
           ORDER BY measured_at DESC LIMIT 1) b ON true
        LEFT JOIN LATERAL (
          SELECT measured_at, value FROM measurement_values
           WHERE organization_id = ${orgId}::uuid AND client_id = c.id AND metric_id = ${weightId}::uuid AND measured_at >= ${start}
           ORDER BY measured_at ASC LIMIT 1) f ON true`);
    for (const r of result.rows) {
      const w = r.w_at ? { value: Number(r.w_v), measuredAt: new Date(r.w_at).toISOString() } : null;
      // Hay cambio solo si el último peso es del período y distinto del de la base.
      const changed = w && r.base_at && new Date(r.w_at!).getTime() >= start.getTime() && new Date(r.base_at).getTime() !== new Date(r.w_at!).getTime();
      out.set(r.client_id, {
        lastMeasuredAt: r.last_at ? new Date(r.last_at).toISOString() : null,
        weight: w,
        weightChange: changed ? metricChange(Number(r.base_v), w.value, weight?.decimals ?? 1) : null,
      });
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Escritura
  // ---------------------------------------------------------------------------

  /**
   * Guarda una toma de medidas. Con `origin` la toma sale de un reporte de
   * equipo que el profesional ya revisó (InBody).
   */
  async create(actor: Actor, clientId: string, input: MeasurementInput, origin?: { deviceReportId: string }): Promise<MeasurementSession> {
    if (!actor.membershipId) throw ApiError.forbidden();
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const catalog = await this.catalog(actor.orgId);
    this.checkMeasured(catalog, input.values);
    const measured = Object.fromEntries(Object.entries(input.values).filter((e): e is [string, number] => e[1] !== undefined));
    if (Object.keys(measured).length === 0) throw invalid({ values: 'Anotá al menos una medida.' });
    await this.checkConsultation(actor.orgId, clientId, input.consultationId);
    const customFields = await this.customFields.clean(actor.orgId, 'measurement_session', input.customFields);
    const measuredAt = new Date(input.measuredAt);
    const derived = await this.derive(actor, clientId, catalog, measured, measuredAt, input.bmrFormula ?? DEFAULT_BMR);

    const [session] = await this.db
      .tx()
      .insert(measurementSessions)
      .values({
        organizationId: actor.orgId,
        clientId,
        membershipId: actor.membershipId,
        consultationId: input.consultationId ?? null,
        measuredAt,
        source: origin ? 'device_report' : 'manual',
        deviceReportId: origin?.deviceReportId ?? null,
        formulaSetVersion: FORMULA_SET_VERSION,
        notes: input.notes ?? null,
        customFields,
        createdBy: actor.userId,
      })
      .returning();
    const rows = [
      ...Object.entries(measured).map(([code, value]) => ({ metricId: catalog.byCode.get(code)!.id, value, isCalculated: false, formulaCode: null })),
      ...derived.values.map((d) => ({ metricId: catalog.byCode.get(d.code)!.id, value: d.value, isCalculated: true, formulaCode: d.formulaCode })),
    ];
    await this.db
      .tx()
      .insert(measurementValues)
      .values(rows.map((r) => ({ ...r, organizationId: actor.orgId, sessionId: session!.id, clientId, measuredAt })));

    const [dto] = await this.toDtos(actor.orgId, catalog, [session!]);
    return { ...dto!, skipped: derived.skipped, usedFallbackHeight: derived.usedFallbackHeight };
  }

  /**
   * Corrige una sesión. En "values", una medida con número se guarda, una
   * vacía se quita y las que no vienen quedan igual. Los indicadores se
   * vuelven a calcular con la versión de fórmulas vigente.
   */
  async update(actor: Actor, clientId: string, id: string, input: MeasurementUpdate): Promise<MeasurementSession> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const current = await this.row(actor.orgId, clientId, id);
    const catalog = await this.catalog(actor.orgId);
    const existing = (await this.valuesBySession(actor.orgId, catalog, [id])).get(id) ?? [];

    const measured: Record<string, number> = Object.fromEntries(existing.filter((v) => !v.isCalculated).map((v) => [v.code, v.value]));
    if (input.values) {
      this.checkMeasured(catalog, input.values);
      for (const [code, value] of Object.entries(input.values)) {
        if (value === undefined) delete measured[code];
        else measured[code] = value;
      }
      if (Object.keys(measured).length === 0) throw invalid({ values: 'Anotá al menos una medida.' });
    }
    if (input.consultationId !== undefined) await this.checkConsultation(actor.orgId, clientId, input.consultationId);

    const set: Partial<typeof measurementSessions.$inferInsert> = {};
    if (input.measuredAt !== undefined) set.measuredAt = new Date(input.measuredAt);
    if (input.notes !== undefined) set.notes = input.notes;
    if (input.consultationId !== undefined) set.consultationId = input.consultationId;
    if (input.customFields !== undefined)
      set.customFields = await this.customFields.clean(actor.orgId, 'measurement_session', input.customFields, current.customFields);

    const recompute = input.values !== undefined || input.measuredAt !== undefined || input.bmrFormula !== undefined;
    if (recompute) set.formulaSetVersion = FORMULA_SET_VERSION;
    let session = current;
    if (Object.keys(set).length) {
      // El disparador de la sesión copia fecha y cliente a sus valores.
      [session] = (await this.db
        .tx()
        .update(measurementSessions)
        .set(set)
        .where(and(eq(measurementSessions.organizationId, actor.orgId), eq(measurementSessions.id, id)))
        .returning()) as [SessionRow];
    }

    let skipped: MeasurementSession['skipped'];
    let usedFallbackHeight: boolean | undefined;
    if (recompute) {
      const bmrFormula = input.bmrFormula ?? bmrFormulaOf(existing) ?? DEFAULT_BMR;
      const derived = await this.derive(actor, clientId, catalog, measured, session.measuredAt, bmrFormula, id);
      skipped = derived.skipped;
      usedFallbackHeight = derived.usedFallbackHeight;
      const next = new Map<string, { value: number; isCalculated: boolean; formulaCode: string | null }>([
        ...Object.entries(measured).map(([code, value]) => [code, { value, isCalculated: false, formulaCode: null }] as const),
        ...derived.values.map((d) => [d.code, { value: d.value, isCalculated: true, formulaCode: d.formulaCode }] as const),
      ]);
      const before = new Map(existing.map((v) => [v.code, v]));
      const removed = [...before.keys()].filter((code) => !next.has(code)).map((code) => catalog.byCode.get(code)!.id);
      const changed = [...next.entries()].filter(([code, v]) => {
        const old = before.get(code);
        return !old || old.value !== v.value || old.formulaCode !== v.formulaCode;
      });
      if (removed.length) {
        await this.db
          .tx()
          .delete(measurementValues)
          .where(and(eq(measurementValues.organizationId, actor.orgId), eq(measurementValues.sessionId, id), inArray(measurementValues.metricId, removed)));
      }
      if (changed.length) {
        await this.db
          .tx()
          .insert(measurementValues)
          .values(
            changed.map(([code, v]) => ({
              organizationId: actor.orgId,
              sessionId: id,
              metricId: catalog.byCode.get(code)!.id,
              clientId,
              measuredAt: session.measuredAt,
              ...v,
            })),
          )
          .onConflictDoUpdate({
            target: [measurementValues.organizationId, measurementValues.sessionId, measurementValues.metricId],
            set: { value: sql`excluded.value`, isCalculated: sql`excluded.is_calculated`, formulaCode: sql`excluded.formula_code` },
          });
      }
    }

    const [dto] = await this.toDtos(actor.orgId, catalog, [session]);
    return { ...dto!, ...(skipped ? { skipped, usedFallbackHeight } : {}) };
  }

  /** Arranque (D144): cuántas tomas de medidas tiene cada cliente y la última. Uso interno. */
  async sessionCounts(orgId: string, clientIds: readonly string[]): Promise<Map<string, { count: number; lastAt: string | null }>> {
    const out = new Map<string, { count: number; lastAt: string | null }>();
    if (!clientIds.length) return out;
    const rows = await this.db
      .tx()
      .select({
        clientId: measurementSessions.clientId,
        count: sql<number>`count(*)::int`,
        lastAt: sql<string>`max(${measurementSessions.measuredAt})`,
      })
      .from(measurementSessions)
      .where(and(eq(measurementSessions.organizationId, orgId), inArray(measurementSessions.clientId, [...clientIds])))
      .groupBy(measurementSessions.clientId);
    for (const r of rows) out.set(r.clientId, { count: r.count, lastAt: r.lastAt ? new Date(r.lastAt).toISOString() : null });
    return out;
  }
}
