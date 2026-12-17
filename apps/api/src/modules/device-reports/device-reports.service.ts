import { HttpStatus, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import {
  DEVICE_REPORT_RULES,
  DeviceReport,
  DeviceReportConfirm,
  DeviceReportExtracted,
  DeviceReportPage,
  DeviceReportsQuery,
  DeviceReportUploadQuery,
  ERROR_CODES,
  MetricDefinition,
} from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { DatabaseService } from '../../database/database.service';
import { ExportRow } from '../../database/export-rows';
import { deviceReportFormats, deviceReports } from '../../database/schema';
import { ClientsService } from '../clients/clients.service';
import { IamService } from '../iam/iam.service';
import { MeasurementsService } from '../measurements/measurements.service';
import { FilesService } from '../storage/files.service';
import { sniffFile } from '../storage/sniff';
import { pdfLines } from './pdf-text';
import { looksLikeCsv, readInbodyLines, readLookinBodyCsv, ReaderError } from './readers';

type Row = typeof deviceReports.$inferSelect;
type Format = typeof deviceReportFormats.$inferSelect;

function bad(message: string): ApiError {
  return new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, message);
}

function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify([createdAt.toISOString(), id])).toString('base64url');
}

function decodeCursor(cursor: string | undefined): [string, string] | null {
  if (!cursor) return null;
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && v.length === 2 && !Number.isNaN(Date.parse(v[0])) && /^[0-9a-f-]{36}$/i.test(v[1])) return v as [string, string];
  } catch {
    // cursor dañado
  }
  throw bad('La página pedida no es válida.');
}

const UNSUPPORTED = 'Subí el PDF de la hoja de resultados de InBody o el CSV que exporta LookinBody.';

/**
 * Reportes de equipos (InBody). Subir guarda el archivo y lo que leyó el
 * lector; nada entra al expediente hasta que el profesional revisa y confirma.
 * Confirmar crea una toma de medidas con source = 'device_report'.
 */
@Injectable()
export class DeviceReportsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly files: FilesService,
    private readonly iam: IamService,
    private readonly measurements: MeasurementsService,
  ) {}

  async list(actor: Actor, clientId: string, query: DeviceReportsQuery): Promise<DeviceReportPage> {
    await this.clients.assertAccess(actor, clientId);
    const cursor = decodeCursor(query.cursor);
    const rows = await this.db
      .tx()
      .select()
      .from(deviceReports)
      .where(
        and(
          eq(deviceReports.organizationId, actor.orgId),
          eq(deviceReports.clientId, clientId),
          cursor ? sql`(${deviceReports.createdAt}, ${deviceReports.id}) < (${cursor[0]}::timestamptz, ${cursor[1]}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(deviceReports.createdAt), desc(deviceReports.id))
      .limit(DEVICE_REPORT_RULES.pageSize + 1);
    const page = rows.slice(0, DEVICE_REPORT_RULES.pageSize);
    const last = page[page.length - 1];
    return {
      items: await this.toDtos(actor.orgId, page),
      nextCursor: rows.length > DEVICE_REPORT_RULES.pageSize && last ? encodeCursor(last.createdAt, last.id) : null,
    };
  }

  async get(actor: Actor, clientId: string, id: string): Promise<DeviceReport> {
    await this.clients.assertAccess(actor, clientId);
    const [dto] = await this.toDtos(actor.orgId, [await this.row(actor.orgId, clientId, id)]);
    return dto!;
  }

  async file(actor: Actor, clientId: string, id: string): Promise<{ body: Buffer; mimeType: string; name: string }> {
    await this.clients.assertAccess(actor, clientId);
    const report = await this.row(actor.orgId, clientId, id);
    const file = await this.files.read(actor.orgId, report.fileId);
    if (!file) throw ApiError.notFound('El archivo de este reporte no está disponible.');
    const ext = file.mimeType === 'application/pdf' ? 'pdf' : 'csv';
    return { body: file.body, mimeType: file.mimeType, name: `inbody-${report.createdAt.toISOString().slice(0, 10)}.${ext}` };
  }

  async upload(actor: Actor, clientId: string, query: DeviceReportUploadQuery, body: unknown): Promise<DeviceReport> {
    if (!actor.membershipId) throw ApiError.forbidden();
    await this.clients.assertAccess(actor, clientId, { writable: true });
    if (!Buffer.isBuffer(body) || body.length === 0) throw bad(UNSUPPORTED);
    if (body.length > DEVICE_REPORT_RULES.maxBytes) throw bad('El archivo puede pesar hasta 10 MB.');

    let formatCode: 'inbody_sheet' | 'lookinbody_csv';
    let mimeType: string;
    let extracted: DeviceReportExtracted;
    try {
      if (sniffFile(body) === 'application/pdf') {
        formatCode = 'inbody_sheet';
        mimeType = 'application/pdf';
        extracted = readInbodyLines(await pdfLines(body));
      } else if (looksLikeCsv(body)) {
        formatCode = 'lookinbody_csv';
        mimeType = 'text/csv';
        extracted = readLookinBodyCsv(body.toString('utf8'));
      } else {
        throw bad(UNSUPPORTED);
      }
    } catch (e) {
      // Un archivo que no se puede leer (o que trae a varias personas) no se guarda.
      if (e instanceof ReaderError) throw bad(e.message);
      throw e;
    }
    extracted = this.checkRanges(extracted, await this.measurements.definitions(actor));

    const format = await this.format(formatCode);
    const file = await this.files.create({
      organizationId: actor.orgId,
      clientId,
      uploadedBy: actor.userId,
      purpose: 'device_report',
      mimeType,
      body,
      originalName: query.name ?? null,
    });
    const [row] = await this.db
      .tx()
      .insert(deviceReports)
      .values({
        organizationId: actor.orgId,
        clientId,
        fileId: file.id,
        formatId: format?.id ?? null,
        status: 'needs_review',
        extracted,
        uploadedBy: actor.userId,
      })
      .returning();
    const [dto] = await this.toDtos(actor.orgId, [row!]);
    return dto!;
  }

  /** El profesional revisó los valores (y los corrigió si hacía falta): entran al expediente. */
  async confirm(actor: Actor, clientId: string, id: string, input: DeviceReportConfirm): Promise<DeviceReport> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const report = await this.row(actor.orgId, clientId, id, true);
    this.assertPending(report);
    const session = await this.measurements.create(actor, clientId, { ...input, values: input.values }, { deviceReportId: id });
    const [row] = await this.db
      .tx()
      .update(deviceReports)
      .set({
        status: 'confirmed',
        measurementSessionId: session.id,
        measuredAt: new Date(session.measuredAt),
        reviewedBy: actor.userId,
        confirmedAt: sql`now()`,
      })
      .where(and(eq(deviceReports.organizationId, actor.orgId), eq(deviceReports.id, id)))
      .returning();
    const [dto] = await this.toDtos(actor.orgId, [row!]);
    return dto!;
  }

  /** No era de este cliente, era una prueba repetida, etc. Queda el registro, sin medidas. */
  async discard(actor: Actor, clientId: string, id: string): Promise<DeviceReport> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    const report = await this.row(actor.orgId, clientId, id, true);
    this.assertPending(report);
    const [row] = await this.db
      .tx()
      .update(deviceReports)
      .set({ status: 'discarded', reviewedBy: actor.userId })
      .where(and(eq(deviceReports.organizationId, actor.orgId), eq(deviceReports.id, id)))
      .returning();
    const [dto] = await this.toDtos(actor.orgId, [row!]);
    return dto!;
  }

  // ---------------------------------------------------------------------------

  private assertPending(report: Row): void {
    if (report.status === 'confirmed') throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Este reporte ya se confirmó.');
    if (report.status !== 'needs_review') throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Este reporte ya se descartó.');
  }

  /** Un valor fuera del rango del catálogo no se propone: casi siempre es una lectura equivocada. */
  private checkRanges(extracted: DeviceReportExtracted, catalog: MetricDefinition[]): DeviceReportExtracted {
    const byCode = new Map(catalog.map((m) => [m.code, m]));
    const values: Record<string, number> = {};
    const warnings = [...extracted.warnings];
    for (const [code, value] of Object.entries(extracted.values)) {
      const def = byCode.get(code);
      if (!def || def.isCalculated) continue;
      if ((def.minValue !== null && value < def.minValue) || (def.maxValue !== null && value > def.maxValue)) {
        warnings.push(`${def.name}: se leyó ${value} ${def.unit}, fuera de rango; no se propone. Revisalo en el reporte.`);
        continue;
      }
      values[code] = Number(value.toFixed(def.decimals));
    }
    return { ...extracted, values, warnings };
  }

  private async format(code: string): Promise<Format | undefined> {
    const [row] = await this.db
      .tx()
      .select()
      .from(deviceReportFormats)
      .where(and(eq(deviceReportFormats.code, code), isNull(deviceReportFormats.organizationId), eq(deviceReportFormats.isActive, true)))
      .limit(1);
    return row;
  }

  private async row(orgId: string, clientId: string, id: string, lock = false): Promise<Row> {
    const q = this.db
      .tx()
      .select()
      .from(deviceReports)
      .where(and(eq(deviceReports.organizationId, orgId), eq(deviceReports.clientId, clientId), eq(deviceReports.id, id)))
      .limit(1);
    const [row] = lock ? await q.for('update') : await q;
    if (!row) throw ApiError.notFound('No encontramos ese reporte.');
    return row;
  }

  private async toDtos(orgId: string, rows: Row[]): Promise<DeviceReport[]> {
    if (!rows.length) return [];
    const formatIds = [...new Set(rows.map((r) => r.formatId).filter((v): v is string => !!v))];
    const [meta, names, formats] = await Promise.all([
      this.files.metadataMany(orgId, rows.map((r) => r.fileId)),
      this.iam.namesByUser(orgId, rows.flatMap((r) => [r.uploadedBy, r.reviewedBy])),
      formatIds.length
        ? this.db
            .tx()
            .select({ id: deviceReportFormats.id, model: deviceReportFormats.model, vendor: deviceReportFormats.vendor })
            .from(deviceReportFormats)
            .where(and(inArray(deviceReportFormats.id, formatIds), or(isNull(deviceReportFormats.organizationId), eq(deviceReportFormats.organizationId, orgId))))
        : Promise.resolve([]),
    ]);
    const formatName = new Map(formats.map((f) => [f.id, `${f.vendor} · ${f.model}`]));
    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      formatName: r.formatId ? (formatName.get(r.formatId) ?? null) : null,
      originalName: meta.get(r.fileId)?.originalName ?? null,
      mimeType: meta.get(r.fileId)?.mimeType ?? 'application/pdf',
      extracted: r.extracted ?? null,
      measuredAt: r.measuredAt?.toISOString() ?? null,
      measurementSessionId: r.measurementSessionId,
      error: r.error,
      uploadedByName: r.uploadedBy ? (names.get(r.uploadedBy) ?? null) : null,
      reviewedByName: r.reviewedBy ? (names.get(r.reviewedBy) ?? null) : null,
      createdAt: r.createdAt.toISOString(),
      confirmedAt: r.confirmedAt?.toISOString() ?? null,
    }));
  }

  // Exportación de datos del titular ---------------------------------------------

  async exportData(orgId: string, clientId: string): Promise<{ rows: ExportRow[]; files: { fileId: string; date: string; ext: string }[] }> {
    const rows = await this.db
      .tx()
      .select()
      .from(deviceReports)
      .where(and(eq(deviceReports.organizationId, orgId), eq(deviceReports.clientId, clientId)))
      .orderBy(deviceReports.createdAt, deviceReports.id);
    const meta = await this.files.metadataMany(orgId, rows.map((r) => r.fileId));
    return {
      rows: rows.map((r) => ({
        subido: r.createdAt.toISOString(),
        estado: r.status,
        medido: r.measuredAt?.toISOString() ?? null,
        valores_leidos: r.extracted?.values ?? null,
      })),
      files: rows.map((r) => ({
        fileId: r.fileId,
        date: r.createdAt.toISOString().slice(0, 10),
        ext: meta.get(r.fileId)?.mimeType === 'text/csv' ? 'csv' : 'pdf',
      })),
    };
  }
}
