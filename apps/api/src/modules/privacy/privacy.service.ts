import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  addBusinessDays,

  DATA_REQUEST_TYPE_TEAM_LABELS,
  DataExport,
  DataRequest,
  DataRequestCreate,
  DataRequestListQuery,
  DataRequestUpdate,
  dateInZone,
  ERROR_CODES,
  formatLongDate,
  Page,
  PRIVACY_RULES,
} from '@sn/shared';
import { and, asc, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { buildZip, ZipEntry } from '../../common/zip/zip';
import { DatabaseService } from '../../database/database.service';
import { dataExportRequests, dataSubjectRequests } from '../../database/schema';
import { AppointmentsService } from '../appointments/appointments.service';
import { MessagingService } from '../messaging/messaging.service';
import { AuditService } from '../audit/audit.service';
import { ChecklistService } from '../checklist/checklist.service';
import { ClientsService } from '../clients/clients.service';
import { MeasurementsService } from '../measurements/measurements.service';
import { NotificationsService } from '../notifications/notifications.service';
import { MealPlansService } from '../nutrition/meal-plans.service';
import { OrganizationsService } from '../platform/organizations.service';
import { QuestionnairesService } from '../questionnaires/questionnaires.service';
import { RecordsService } from '../records/records.service';
import { RemindersService } from '../reminders/reminders.service';
import { FilesService } from '../storage/files.service';
import { AiService } from '../ai/ai.service';
import { DeviceReportsService } from '../device-reports/device-reports.service';
import { SiteService } from '../site/site.service';
import { PhotosService } from '../photos/photos.service';
import { RoutinesService } from '../training/routines.service';
import { WorkoutsService } from '../training/workouts.service';

type ExportRow = typeof dataExportRequests.$inferSelect;
type RequestRow = typeof dataSubjectRequests.$inferSelect;

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
  requestId?: string;
}

/** Después de este tiempo, una exportación que quedó "preparando" (el trabajador se cayó) se vuelve a tomar. */
const STALE_MINUTES = 15;
const MAX_ATTEMPTS = 3;
const OPEN_STATUSES = ['received', 'in_progress'] as const;

const LEEME = `Datos personales exportados

Este archivo tiene los datos que la organización guarda sobre vos:

- datos.json: todos tus datos en un formato que otro sistema puede leer
  (perfil, expediente, mediciones, planes, cumplimiento, entrenamiento,
  cuestionarios, recordatorios, citas, mensajes, fotos de progreso,
  reportes de InBody, la solicitud que dejaste en el sitio, si llegaste
  por ahí, y los resúmenes que tu equipo preparó con apoyo de IA).
  Las fechas van en UTC.
- documentos/: los documentos de tu expediente.
- fotos/: tus fotos de progreso.
- equipos/: los reportes de InBody que subió tu equipo.

Si algún dato está mal, pedí que lo corrijan desde «Mis datos» en el portal.
`;

function toExport(r: ExportRow): DataExport {
  return {
    id: r.id,
    clientId: r.clientId!,
    status: r.status,
    requestedFrom: r.requestedFrom,
    sizeBytes: r.sizeBytes,
    createdAt: r.createdAt.toISOString(),
    completedAt: r.completedAt?.toISOString() ?? null,
    expiresAt: r.expiresAt?.toISOString() ?? null,
  };
}

function encodeCursor(parts: [string, string]): string {
  return Buffer.from(JSON.stringify(parts)).toString('base64url');
}

function decodeCursor(cursor: string): [string, string] | null {
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'string') return v as [string, string];
  } catch {
    // cursor dañado
  }
  return null;
}

/** Nombre de archivo seguro: letras, números y guiones. */
function slug(text: string, max = 60): string {
  const s = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max);
  return s || 'archivo';
}

const EXTENSIONS: Record<string, string> = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/**
 * Datos del titular (D98 a D101): exportación de los datos de un cliente y
 * solicitudes sobre sus datos. La exportación la arma el trabajador: cada
 * módulo entrega su parte con `exportData` y aquí se junta en un ZIP.
 */
@Injectable()
export class PrivacyService {
  private readonly logger = new Logger(PrivacyService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly records: RecordsService,
    private readonly measurements: MeasurementsService,
    private readonly mealPlans: MealPlansService,
    private readonly checklist: ChecklistService,
    private readonly routines: RoutinesService,
    private readonly workouts: WorkoutsService,
    private readonly questionnaires: QuestionnairesService,
    private readonly reminders: RemindersService,
    private readonly appointments: AppointmentsService,
    private readonly messaging: MessagingService,
    private readonly photos: PhotosService,
    private readonly deviceReports: DeviceReportsService,
    private readonly ai: AiService,
    private readonly site: SiteService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly organizations: OrganizationsService,
  ) {}

  private async timeZone(orgId: string): Promise<string> {
    const org = await this.organizations.getAccessInfo(orgId);
    return org?.timezone ?? 'America/Costa_Rica';
  }

  /** Cliente del actor: en el portal, el suyo; en el equipo, verifica el acceso. */
  private async clientOf(actor: Actor, clientId: string | null): Promise<string> {
    if (actor.kind === 'client') {
      if (!actor.clientId) throw ApiError.forbidden();
      return actor.clientId;
    }
    if (!clientId) throw ApiError.notFound('No encontramos ese cliente.');
    await this.clients.assertAccess(actor, clientId);
    return clientId;
  }

  // ---------------------------------------------------------------------------
  // Exportación
  // ---------------------------------------------------------------------------

  async listExports(actor: Actor, clientId: string | null): Promise<DataExport[]> {
    const id = await this.clientOf(actor, clientId);
    const rows = await this.db
      .tx()
      .select()
      .from(dataExportRequests)
      .where(and(eq(dataExportRequests.organizationId, actor.orgId), eq(dataExportRequests.clientId, id)))
      .orderBy(desc(dataExportRequests.createdAt))
      .limit(10);
    return rows.map(toExport);
  }

  /**
   * Pide una exportación. Si ya hay una en cola o preparándose, devuelve esa.
   * Hasta 3 por cliente en 24 horas.
   */
  async requestExport(actor: Actor, clientId: string | null): Promise<DataExport> {
    const id = await this.clientOf(actor, clientId);
    const tx = this.db.tx();
    const recent = await tx
      .select()
      .from(dataExportRequests)
      .where(
        and(
          eq(dataExportRequests.organizationId, actor.orgId),
          eq(dataExportRequests.clientId, id),
          gt(dataExportRequests.createdAt, sql`now() - interval '24 hours'`),
        ),
      )
      .orderBy(desc(dataExportRequests.createdAt));
    const open = recent.find((r) => r.status === 'pending' || r.status === 'processing');
    if (open) return toExport(open);
    if (recent.length >= PRIVACY_RULES.exportsPerDay) {
      throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, `Ya se pidieron ${PRIVACY_RULES.exportsPerDay} exportaciones hoy. Usá la última o probá mañana.`);
    }
    const [row] = await tx
      .insert(dataExportRequests)
      .values({ organizationId: actor.orgId, scope: 'client', clientId: id, requestedBy: actor.userId, requestedFrom: actor.kind === 'client' ? 'portal' : 'team' })
      .returning();
    return toExport(row!);
  }

  /** Descarga del ZIP. Queda en la bitácora como exportación. */
  async download(actor: Actor, clientId: string | null, exportId: string, meta: RequestMeta): Promise<{ body: Buffer; fileName: string }> {
    const id = await this.clientOf(actor, clientId);
    const [row] = await this.db
      .tx()
      .select()
      .from(dataExportRequests)
      .where(and(eq(dataExportRequests.organizationId, actor.orgId), eq(dataExportRequests.id, exportId), eq(dataExportRequests.clientId, id)));
    if (!row) throw ApiError.notFound('No encontramos esa exportación.');
    if (row.status !== 'ready' || !row.fileId || !row.expiresAt || row.expiresAt.getTime() <= Date.now()) {
      throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Esta exportación no está disponible. Pedí una nueva.');
    }
    const file = await this.files.read(actor.orgId, row.fileId);
    if (!file) throw ApiError.notFound('El archivo ya no está disponible. Pedí una nueva exportación.');
    await this.audit.record({
      organizationId: actor.orgId,
      actorUserId: actor.userId,
      actorType: actor.kind === 'client' ? 'client' : 'user',
      action: 'export',
      entityType: 'data_export_requests',
      entityId: row.id,
      clientId: id,
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return { body: file.body, fileName: file.originalName ?? 'datos.zip' };
  }

  /** Arma el ZIP de un cliente: cada módulo entrega su parte. */
  async buildClientArchive(orgId: string, clientId: string, now: Date): Promise<{ body: Buffer; fileName: string }> {
    const profile = await this.clients.exportData(orgId, clientId);
    const record = await this.records.exportData(orgId, clientId);
    const checklist = await this.checklist.exportData(orgId, clientId);
    const photos = await this.photos.exportData(orgId, clientId);
    const devices = await this.deviceReports.exportData(orgId, clientId);
    const data = {
      generado: now.toISOString(),
      formato: 'sistema-nutricional/exportacion-cliente@1',
      cliente: profile.cliente,
      equipo_de_atencion: profile.equipo,
      expediente: record.sections,
      mediciones: await this.measurements.exportData(orgId, clientId),
      planes_alimenticios: await this.mealPlans.exportData(orgId, clientId),
      checklist: checklist.marcas,
      cumplimiento_diario: checklist.cumplimiento_diario,
      rutinas: await this.routines.exportData(orgId, clientId),
      entrenamientos: await this.workouts.exportData(orgId, clientId),
      cuestionarios: await this.questionnaires.exportData(orgId, clientId),
      recordatorios: await this.reminders.exportData(orgId, clientId),
      citas: await this.appointments.exportData(orgId, clientId),
      mensajes: await this.messaging.exportData(orgId, clientId),
      fotos_de_progreso: photos.rows,
      reportes_de_equipos: devices.rows,
      solicitud_desde_el_sitio: await this.site.exportData(orgId, clientId),
      borradores_de_ia: await this.ai.exportData(orgId, clientId),
    };
    const entries: ZipEntry[] = [
      { name: 'LEEME.txt', body: Buffer.from(LEEME, 'utf8') },
      { name: 'datos.json', body: Buffer.from(JSON.stringify(data, null, 2), 'utf8') },
    ];
    const used = new Set<string>();
    for (const doc of record.documents) {
      const file = await this.files.read(orgId, doc.fileId);
      if (!file) continue;
      const base = `documentos/${doc.date}-${slug(doc.title)}`;
      let name = `${base}.${EXTENSIONS[file.mimeType] ?? 'bin'}`;
      for (let i = 2; used.has(name); i++) name = `${base}-${i}.${EXTENSIONS[file.mimeType] ?? 'bin'}`;
      used.add(name);
      entries.push({ name, body: file.body });
    }
    for (const photo of photos.files) {
      const file = await this.files.read(orgId, photo.fileId);
      if (!file) continue;
      const base = `fotos/${photo.date}-${photo.pose}`;
      let name = `${base}.${EXTENSIONS[file.mimeType] ?? 'bin'}`;
      for (let i = 2; used.has(name); i++) name = `${base}-${i}.${EXTENSIONS[file.mimeType] ?? 'bin'}`;
      used.add(name);
      entries.push({ name, body: file.body });
    }
    for (const report of devices.files) {
      const file = await this.files.read(orgId, report.fileId);
      if (!file) continue;
      const base = `equipos/${report.date}-inbody`;
      let name = `${base}.${report.ext}`;
      for (let i = 2; used.has(name); i++) name = `${base}-${i}.${report.ext}`;
      used.add(name);
      entries.push({ name, body: file.body });
    }
    const code = typeof profile.cliente.code === 'string' ? profile.cliente.code : 'cliente';
    return { body: buildZip(entries, now), fileName: `datos-${slug(code, 30)}-${now.toISOString().slice(0, 10)}.zip` };
  }

  /**
   * Trabajador: arma las exportaciones pendientes de todas las organizaciones,
   * de a una por transacción (SKIP LOCKED). Una que falla se reintenta hasta 3
   * veces. Devuelve cuántas quedaron listas.
   */
  async processExports(now: Date = new Date(), max = 20): Promise<number> {
    let done = 0;
    for (let i = 0; i < max; i++) {
      const claimed = await this.db.asSystem(async (tx) => {
        const res = await tx.execute<{ organization_id: string; id: string }>(sql`
          UPDATE ${dataExportRequests} d
             SET status = 'processing', started_at = now(), attempts = d.attempts + 1
           WHERE (d.organization_id, d.id) = (
                   SELECT q.organization_id, q.id FROM ${dataExportRequests} q
                    WHERE q.status = 'pending'
                       OR (q.status = 'processing' AND q.started_at < now() - make_interval(mins => ${STALE_MINUTES}))
                    ORDER BY q.created_at
                    LIMIT 1
                    FOR UPDATE SKIP LOCKED)
          RETURNING d.organization_id, d.id`);
        return res.rows[0] ?? null;
      });
      if (!claimed) break;
      const ok = await this.processOne(claimed.organization_id, claimed.id, now);
      if (ok) done++;
    }
    return done;
  }

  private async processOne(orgId: string, id: string, now: Date): Promise<boolean> {
    const [row] = await this.db.asSystem((tx) =>
      tx.select().from(dataExportRequests).where(and(eq(dataExportRequests.organizationId, orgId), eq(dataExportRequests.id, id))),
    );
    if (!row || !row.clientId) return false;
    if (row.attempts > MAX_ATTEMPTS) {
      await this.finishFailed(row);
      return false;
    }
    try {
      await this.db.asSystem(
        async (tx) => {
          const archive = await this.buildClientArchive(orgId, row.clientId!, now);
          const file = await this.files.create({
            organizationId: orgId,
            clientId: row.clientId,
            uploadedBy: row.requestedBy,
            purpose: 'export',
            mimeType: 'application/zip',
            body: archive.body,
            originalName: archive.fileName,
          });
          await tx
            .update(dataExportRequests)
            .set({
              status: 'ready',
              fileId: file.id,
              sizeBytes: archive.body.length,
              error: null,
              completedAt: now,
              expiresAt: new Date(now.getTime() + PRIVACY_RULES.exportTtlDays * 86_400_000),
            })
            .where(and(eq(dataExportRequests.organizationId, orgId), eq(dataExportRequests.id, id)));
          await this.notifyReady(row);
        },
        { orgId, userId: row.requestedBy ?? undefined },
      );
      return true;
    } catch (err) {
      // Sin datos del cliente en el registro: solo el tipo de error.
      this.logger.error(`Exportación ${id}: ${(err as Error).name}`);
      if (row.attempts >= MAX_ATTEMPTS) await this.finishFailed(row);
      else
        await this.db.asSystem((tx) =>
          tx
            .update(dataExportRequests)
            .set({ status: 'pending', error: 'No se pudo preparar; se vuelve a intentar.' })
            .where(and(eq(dataExportRequests.organizationId, orgId), eq(dataExportRequests.id, id))),
        );
      return false;
    }
  }

  private async finishFailed(row: ExportRow): Promise<void> {
    await this.db.asSystem(async (tx) => {
      await tx
        .update(dataExportRequests)
        .set({ status: 'failed', error: 'No se pudo preparar la exportación.', completedAt: sql`now()` })
        .where(and(eq(dataExportRequests.organizationId, row.organizationId), eq(dataExportRequests.id, row.id)));
    });
  }

  private async notifyReady(row: ExportRow): Promise<void> {
    if (!row.requestedBy) return;
    const portal = row.requestedFrom === 'portal';
    let title = 'Tus datos están listos';
    if (!portal) {
      const name = (await this.clients.namesByClient(row.organizationId, [row.clientId!])).get(row.clientId!) ?? 'el cliente';
      title = `Los datos de ${name} están listos`;
    }
    await this.notifications.notify({
      orgId: row.organizationId,
      userId: row.requestedBy,
      clientId: row.clientId,
      category: 'system',
      title,
      body: `Podés descargarlos durante ${PRIVACY_RULES.exportTtlDays} días.`,
      url: portal ? '/portal/datos' : `/app/clientes/${row.clientId}?seccion=privacidad`,
      dedupeKey: `export:${row.id}`,
    });
  }

  /** Trabajador: vence las exportaciones viejas y borra su archivo. */
  async expireExports(now: Date = new Date()): Promise<number> {
    return this.db.asSystem(async (tx) => {
      const res = await tx.execute<{ organization_id: string; file_id: string | null }>(sql`
        UPDATE ${dataExportRequests} d
           SET status = 'expired'
         WHERE (d.organization_id, d.id) IN (
                 SELECT q.organization_id, q.id FROM ${dataExportRequests} q
                  WHERE q.status = 'ready' AND q.expires_at <= ${now}
                  ORDER BY q.expires_at
                  LIMIT 200
                  FOR UPDATE SKIP LOCKED)
        RETURNING d.organization_id, d.file_id`);
      for (const r of res.rows) if (r.file_id) await this.files.retire(r.organization_id, r.file_id);
      return res.rows.length;
    });
  }

  // ---------------------------------------------------------------------------
  // Solicitudes del titular
  // ---------------------------------------------------------------------------

  private async toRequests(orgId: string, rows: RequestRow[], withNames: boolean): Promise<DataRequest[]> {
    const today = dateInZone(await this.timeZone(orgId));
    const names = withNames ? await this.clients.namesByClient(orgId, rows.map((r) => r.clientId)) : new Map<string, string>();
    return rows.map((r) => ({
      id: r.id,
      clientId: r.clientId,
      clientName: names.get(r.clientId) ?? null,
      requestType: r.requestType,
      status: r.status,
      channel: r.channel,
      details: r.details,
      receivedAt: r.receivedAt.toISOString(),
      dueOn: r.dueOn,
      overdue: (r.status === 'received' || r.status === 'in_progress') && r.dueOn < today,
      resolvedAt: r.resolvedAt?.toISOString() ?? null,
      resolutionNotes: r.resolutionNotes,
    }));
  }

  /** Solicitudes de un cliente (en el portal, las suyas). */
  async listForClient(actor: Actor, clientId: string | null): Promise<DataRequest[]> {
    const id = await this.clientOf(actor, clientId);
    const rows = await this.db
      .tx()
      .select()
      .from(dataSubjectRequests)
      .where(and(eq(dataSubjectRequests.organizationId, actor.orgId), eq(dataSubjectRequests.clientId, id)))
      .orderBy(desc(dataSubjectRequests.receivedAt))
      .limit(50);
    return this.toRequests(actor.orgId, rows, actor.kind !== 'client');
  }

  /**
   * Registra una solicitud: el cliente desde el portal o el equipo cuando
   * llega por otro medio. La fecha límite cuenta 5 días hábiles desde hoy en
   * la zona de la organización. Avisa al equipo que atiende al cliente.
   */
  async createRequest(actor: Actor, clientId: string | null, input: DataRequestCreate): Promise<DataRequest> {
    const id = await this.clientOf(actor, clientId);
    const tx = this.db.tx();
    const [{ open }] = (await tx
      .select({ open: sql<number>`count(*)::int` })
      .from(dataSubjectRequests)
      .where(
        and(
          eq(dataSubjectRequests.organizationId, actor.orgId),
          eq(dataSubjectRequests.clientId, id),
          inArray(dataSubjectRequests.status, [...OPEN_STATUSES]),
        ),
      )) as [{ open: number }];
    if (open >= PRIVACY_RULES.openRequestsPerClient) {
      throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, `Ya hay ${open} solicitudes abiertas. Esperá a que se respondan antes de hacer otra.`);
    }
    const today = dateInZone(await this.timeZone(actor.orgId));
    const [row] = await tx
      .insert(dataSubjectRequests)
      .values({
        organizationId: actor.orgId,
        clientId: id,
        requestType: input.requestType,
        channel: actor.kind === 'client' ? 'portal' : 'team',
        details: input.details,
        dueOn: addBusinessDays(today, PRIVACY_RULES.responseBusinessDays),
        createdBy: actor.userId,
      })
      .returning();
    if (actor.kind === 'client') {
      const name = (await this.clients.namesByClient(actor.orgId, [id])).get(id) ?? 'Un cliente';
      for (const userId of await this.clients.careTeamUserIds(actor.orgId, id)) {
        await this.notifications.notify({
          orgId: actor.orgId,
          userId,
          clientId: id,
          category: 'system',
          title: `${name} hizo una solicitud sobre sus datos`,
          body: `${DATA_REQUEST_TYPE_TEAM_LABELS[input.requestType]}. Hay que responder a más tardar el ${formatLongDate(row!.dueOn)}.`,
          url: '/app/solicitudes',
        });
      }
    }
    return (await this.toRequests(actor.orgId, [row!], actor.kind !== 'client'))[0]!;
  }

  /** Solicitudes de los clientes que atiende el actor: abiertas por fecha límite, cerradas de la más reciente. */
  async list(actor: Actor, query: DataRequestListQuery): Promise<Page<DataRequest>> {
    const open = query.state === 'open';
    const conds = [
      eq(dataSubjectRequests.organizationId, actor.orgId),
      open ? inArray(dataSubjectRequests.status, [...OPEN_STATUSES]) : inArray(dataSubjectRequests.status, ['resolved', 'rejected']),
    ];
    const scope = this.clients.accessibleClientCondition(actor, dataSubjectRequests.clientId);
    if (scope) conds.push(scope);
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    if (cursor) {
      conds.push(
        open
          ? sql`(${dataSubjectRequests.dueOn}, ${dataSubjectRequests.id}) > (${cursor[0]}::date, ${cursor[1]}::uuid)`
          : sql`(${dataSubjectRequests.receivedAt}, ${dataSubjectRequests.id}) < (${cursor[0]}::timestamptz, ${cursor[1]}::uuid)`,
      );
    }
    const rows = await this.db
      .tx()
      .select()
      .from(dataSubjectRequests)
      .where(and(...conds))
      .orderBy(...(open ? [asc(dataSubjectRequests.dueOn), asc(dataSubjectRequests.id)] : [desc(dataSubjectRequests.receivedAt), desc(dataSubjectRequests.id)]))
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    return {
      items: await this.toRequests(actor.orgId, page, true),
      nextCursor: rows.length > query.limit && last ? encodeCursor(open ? [last.dueOn, last.id] : [last.receivedAt.toISOString(), last.id]) : null,
    };
  }

  /** Cuántas solicitudes abiertas hay (para el menú). */
  async openCount(actor: Actor): Promise<{ open: number; overdue: number }> {
    const conds = [eq(dataSubjectRequests.organizationId, actor.orgId), inArray(dataSubjectRequests.status, [...OPEN_STATUSES])];
    const scope = this.clients.accessibleClientCondition(actor, dataSubjectRequests.clientId);
    if (scope) conds.push(scope);
    const today = dateInZone(await this.timeZone(actor.orgId));
    const [row] = await this.db
      .tx()
      .select({ open: sql<number>`count(*)::int`, overdue: sql<number>`count(*) FILTER (WHERE ${dataSubjectRequests.dueOn} < ${today}::date)::int` })
      .from(dataSubjectRequests)
      .where(and(...conds));
    return { open: row?.open ?? 0, overdue: row?.overdue ?? 0 };
  }

  /** Cambia el estado. Resolver o rechazar cierra la solicitud y avisa al cliente. */
  async update(actor: Actor, id: string, input: DataRequestUpdate): Promise<DataRequest> {
    const tx = this.db.tx();
    const [row] = await tx
      .select()
      .from(dataSubjectRequests)
      .where(and(eq(dataSubjectRequests.organizationId, actor.orgId), eq(dataSubjectRequests.id, id)));
    if (!row) throw ApiError.notFound('No encontramos esa solicitud.');
    await this.clients.assertAccess(actor, row.clientId);
    if (row.status === 'resolved' || row.status === 'rejected') {
      throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Esta solicitud ya está cerrada.');
    }
    const closing = input.status !== 'in_progress';
    const [updated] = await tx
      .update(dataSubjectRequests)
      .set({
        status: input.status,
        resolutionNotes: input.resolutionNotes ?? row.resolutionNotes,
        ...(closing ? { resolvedAt: sql`now()`, resolvedBy: actor.userId } : {}),
      })
      .where(and(eq(dataSubjectRequests.organizationId, actor.orgId), eq(dataSubjectRequests.id, id)))
      .returning();
    if (closing) {
      const target = (await this.clients.portalTargets(actor.orgId, [row.clientId])).get(row.clientId);
      if (target?.userId) {
        await this.notifications.notify({
          orgId: actor.orgId,
          userId: target.userId,
          clientId: row.clientId,
          category: 'system',
          title: input.status === 'resolved' ? 'Respondimos tu solicitud sobre tus datos' : 'Tu solicitud sobre tus datos fue rechazada',
          body: input.resolutionNotes?.slice(0, 200) ?? null,
          url: '/portal/datos',
        });
      }
    }
    return (await this.toRequests(actor.orgId, [updated!], true))[0]!;
  }
}

