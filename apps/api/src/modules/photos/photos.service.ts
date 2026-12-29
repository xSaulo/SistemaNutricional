import { HttpStatus, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { addDaysIso, dateInZone, ERROR_CODES, PHOTO_RULES, PhotoPage, PhotoPose, PhotosQuery, PhotoUploadQuery, ProgressPhoto } from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { DatabaseService } from '../../database/database.service';
import { ExportRow } from '../../database/export-rows';
import { clients, progressPhotos } from '../../database/schema';
import { AuditService } from '../audit/audit.service';
import { ClientsService } from '../clients/clients.service';
import { IamService } from '../iam/iam.service';
import { OrganizationsService } from '../platform/organizations.service';
import { ConsentsService } from '../records/consents.service';
import { FilesService } from '../storage/files.service';
import { sniffImage } from '../storage/sniff';
import { MalformedImageError, stripImageMetadata } from '../storage/strip-metadata';

type Row = typeof progressPhotos.$inferSelect;

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
  requestId?: string;
}

/** Quién pide: alguien del equipo o el cliente desde el portal. */
type Side = { actor: Actor; clientId: string; portal: boolean };

function encodeCursor(takenOn: string, id: string): string {
  return Buffer.from(JSON.stringify([takenOn, id])).toString('base64url');
}

function decodeCursor(cursor: string | undefined): [string, string] | null {
  if (!cursor) return null;
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && v.length === 2 && /^\d{4}-\d{2}-\d{2}$/.test(v[0]) && /^[0-9a-f-]{36}$/i.test(v[1])) return v as [string, string];
  } catch {
    // cursor dañado
  }
  throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'La página pedida no es válida.');
}

const NO_CONSENT_TEAM =
  'El cliente no ha dado su consentimiento para fotos de progreso. Registralo en la pestaña «Consentimientos» antes de subir o ver fotos.';
const NO_CONSENT_PORTAL = 'Para subir fotos hace falta tu consentimiento. Pedíselo a tu nutricionista en tu próxima consulta.';

/**
 * Fotos de progreso. Ver y subir exige el consentimiento vigente del cliente
 * (tipo progress_photos); sin él, el equipo no ve ninguna. El cliente siempre
 * ve las suyas en el portal, pero sin consentimiento no puede subir nuevas.
 * Retirar una foto la oculta; el archivo se conserva con el expediente.
 */
@Injectable()
export class PhotosService {
  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly consents: ConsentsService,
    private readonly files: FilesService,
    private readonly iam: IamService,
    private readonly audit: AuditService,
    private readonly organizations: OrganizationsService,
  ) {}

  // Equipo ---------------------------------------------------------------------

  async teamList(actor: Actor, clientId: string, query: PhotosQuery, meta: RequestMeta): Promise<PhotoPage> {
    await this.clients.assertAccess(actor, clientId);
    if (!(await this.consents.hasConsent(actor.orgId, clientId, 'progress_photos'))) return { consent: false, items: [], nextCursor: null };
    if (!query.cursor) {
      await this.audit.record({
        organizationId: actor.orgId,
        actorUserId: actor.userId,
        action: 'read',
        entityType: 'progress_photos',
        clientId,
        ip: meta.ip,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    }
    return this.page({ actor, clientId, portal: false }, query, true);
  }

  /**
   * Las fotos que se subieron en un lapso (el seguimiento del día, D159), de la
   * más vieja a la más nueva. Sin consentimiento no se ve ninguna. Si hay fotos,
   * verlas queda en la bitácora como la galería.
   */
  async uploadedBetween(actor: Actor, clientId: string, from: Date, to: Date, meta: RequestMeta): Promise<{ consent: boolean; items: ProgressPhoto[] }> {
    await this.clients.assertAccess(actor, clientId);
    if (!(await this.consents.hasConsent(actor.orgId, clientId, 'progress_photos'))) return { consent: false, items: [] };
    const rows = await this.db
      .tx()
      .select()
      .from(progressPhotos)
      .where(
        and(
          eq(progressPhotos.organizationId, actor.orgId),
          eq(progressPhotos.clientId, clientId),
          isNull(progressPhotos.deletedAt),
          sql`${progressPhotos.createdAt} >= ${from.toISOString()}::timestamptz`,
          sql`${progressPhotos.createdAt} < ${to.toISOString()}::timestamptz`,
        ),
      )
      .orderBy(progressPhotos.createdAt, progressPhotos.id)
      .limit(PHOTO_RULES.pageSize);
    if (rows.length) {
      await this.audit.record({
        organizationId: actor.orgId,
        actorUserId: actor.userId,
        action: 'read',
        entityType: 'progress_photos',
        clientId,
        ip: meta.ip,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    }
    return { consent: true, items: await this.toDtos({ actor, clientId, portal: false }, rows) };
  }

  async teamUpload(actor: Actor, clientId: string, query: PhotoUploadQuery, body: unknown): Promise<ProgressPhoto> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    await this.requireConsent(actor.orgId, clientId, NO_CONSENT_TEAM);
    return this.upload({ actor, clientId, portal: false }, query, body);
  }

  async teamFile(actor: Actor, clientId: string, id: string): Promise<{ body: Buffer; mimeType: string }> {
    await this.clients.assertAccess(actor, clientId);
    await this.requireConsent(actor.orgId, clientId, NO_CONSENT_TEAM, HttpStatus.FORBIDDEN);
    return this.file({ actor, clientId, portal: false }, id);
  }

  async teamRetire(actor: Actor, clientId: string, id: string): Promise<void> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    await this.retire({ actor, clientId, portal: false }, id);
  }

  // Portal ---------------------------------------------------------------------

  async portalList(actor: Actor, query: PhotosQuery): Promise<PhotoPage> {
    const clientId = this.portalClient(actor);
    const consent = await this.consents.hasConsent(actor.orgId, clientId, 'progress_photos');
    const page = await this.page({ actor, clientId, portal: true }, query, consent);
    return page;
  }

  async portalUpload(actor: Actor, query: PhotoUploadQuery, body: unknown): Promise<ProgressPhoto> {
    const clientId = this.portalClient(actor);
    await this.requireConsent(actor.orgId, clientId, NO_CONSENT_PORTAL);
    return this.upload({ actor, clientId, portal: true }, query, body);
  }

  async portalFile(actor: Actor, id: string): Promise<{ body: Buffer; mimeType: string }> {
    return this.file({ actor, clientId: this.portalClient(actor), portal: true }, id);
  }

  async portalRetire(actor: Actor, id: string): Promise<void> {
    await this.retire({ actor, clientId: this.portalClient(actor), portal: true }, id);
  }

  // ---------------------------------------------------------------------------

  private portalClient(actor: Actor): string {
    if (!actor.clientId) throw ApiError.forbidden();
    return actor.clientId;
  }

  private async requireConsent(orgId: string, clientId: string, message: string, status = HttpStatus.CONFLICT): Promise<void> {
    if (!(await this.consents.hasConsent(orgId, clientId, 'progress_photos'))) {
      throw new ApiError(status, status === HttpStatus.FORBIDDEN ? ERROR_CODES.FORBIDDEN : ERROR_CODES.CONFLICT, message);
    }
  }

  private async page(side: Side, query: PhotosQuery, consent: boolean): Promise<PhotoPage> {
    const { actor, clientId } = side;
    const cursor = decodeCursor(query.cursor);
    const rows = await this.db
      .tx()
      .select()
      .from(progressPhotos)
      .where(
        and(
          eq(progressPhotos.organizationId, actor.orgId),
          eq(progressPhotos.clientId, clientId),
          isNull(progressPhotos.deletedAt),
          query.pose ? eq(progressPhotos.pose, query.pose) : undefined,
          cursor ? sql`(${progressPhotos.takenOn}, ${progressPhotos.id}) < (${cursor[0]}::date, ${cursor[1]}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(progressPhotos.takenOn), desc(progressPhotos.id))
      .limit(PHOTO_RULES.pageSize + 1);
    const pageRows = rows.slice(0, PHOTO_RULES.pageSize);
    const items = await this.toDtos(side, pageRows);
    const last = pageRows[pageRows.length - 1];
    return { consent, items, nextCursor: rows.length > PHOTO_RULES.pageSize && last ? encodeCursor(last.takenOn, last.id) : null };
  }

  private async toDtos(side: Side, rows: Row[]): Promise<ProgressPhoto[]> {
    if (!rows.length) return [];
    const { actor, clientId } = side;
    const [meta, names, clientUser] = await Promise.all([
      this.files.metadataMany(actor.orgId, rows.map((r) => r.fileId)),
      this.iam.namesByUser(actor.orgId, rows.map((r) => r.uploadedBy)),
      this.clientUserId(actor.orgId, clientId),
    ]);
    return rows.map((r) => {
      const byClient = !!r.uploadedBy && r.uploadedBy === clientUser;
      return {
        id: r.id,
        takenOn: r.takenOn,
        pose: (r.pose ?? 'other') as PhotoPose,
        notes: r.notes ?? null,
        mimeType: meta.get(r.fileId)?.mimeType ?? 'image/jpeg',
        uploadedByClient: byClient,
        uploadedByName: byClient ? null : r.uploadedBy ? (names.get(r.uploadedBy) ?? null) : null,
        canRetire: side.portal ? byClient : true,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  private async clientUserId(orgId: string, clientId: string): Promise<string | null> {
    const [row] = await this.db
      .tx()
      .select({ userId: clients.userId })
      .from(clients)
      .where(and(eq(clients.organizationId, orgId), eq(clients.id, clientId)))
      .limit(1);
    return row?.userId ?? null;
  }

  private async upload(side: Side, query: PhotoUploadQuery, body: unknown): Promise<ProgressPhoto> {
    const { actor, clientId } = side;
    if (!Buffer.isBuffer(body) || body.length === 0) {
      throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Subí una foto en JPG, PNG o WEBP.');
    }
    if (body.length > PHOTO_RULES.maxBytes) {
      throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'La foto puede pesar hasta 8 MB.');
    }
    const mime = sniffImage(body);
    if (!mime) throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Subí una foto en JPG, PNG o WEBP.');
    let clean: Buffer;
    try {
      clean = stripImageMetadata(body, mime);
    } catch (e) {
      if (e instanceof MalformedImageError) {
        throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'La foto está dañada o incompleta. Probá con otra.');
      }
      throw e;
    }
    const org = await this.organizations.getAccessInfo(actor.orgId);
    const today = dateInZone(org?.timezone ?? 'America/Costa_Rica');
    if (query.takenOn > today) {
      throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'La fecha de la foto no puede ser futura.', {
        takenOn: 'La fecha de la foto no puede ser futura.',
      });
    }
    if (query.takenOn < addDaysIso(today, -PHOTO_RULES.maxDaysBack)) {
      throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'La fecha de la foto es demasiado vieja.', {
        takenOn: 'La fecha de la foto es demasiado vieja.',
      });
    }
    const file = await this.files.create({
      organizationId: actor.orgId,
      clientId,
      uploadedBy: actor.userId,
      purpose: 'progress_photo',
      mimeType: mime,
      body: clean,
      originalName: null,
    });
    const [row] = await this.db
      .tx()
      .insert(progressPhotos)
      .values({
        organizationId: actor.orgId,
        clientId,
        fileId: file.id,
        takenOn: query.takenOn,
        pose: query.pose,
        notes: query.notes ?? null,
        uploadedBy: actor.userId,
      })
      .returning();
    const [dto] = await this.toDtos(side, [row!]);
    return dto!;
  }

  private async row(orgId: string, clientId: string, id: string): Promise<Row> {
    const [row] = await this.db
      .tx()
      .select()
      .from(progressPhotos)
      .where(and(eq(progressPhotos.organizationId, orgId), eq(progressPhotos.clientId, clientId), eq(progressPhotos.id, id), isNull(progressPhotos.deletedAt)))
      .limit(1);
    if (!row) throw ApiError.notFound('No encontramos esa foto.');
    return row;
  }

  private async file(side: Side, id: string): Promise<{ body: Buffer; mimeType: string }> {
    const photo = await this.row(side.actor.orgId, side.clientId, id);
    const file = await this.files.read(side.actor.orgId, photo.fileId);
    if (!file) throw ApiError.notFound('El archivo de esta foto no está disponible.');
    return { body: file.body, mimeType: file.mimeType };
  }

  private async retire(side: Side, id: string): Promise<void> {
    const { actor, clientId } = side;
    const photo = await this.row(actor.orgId, clientId, id);
    if (side.portal && photo.uploadedBy !== actor.userId) {
      throw ApiError.forbidden('Solo podés retirar las fotos que subiste vos. Para las demás, hablá con tu nutricionista.');
    }
    await this.db
      .tx()
      .update(progressPhotos)
      .set({ deletedAt: sql`now()` })
      .where(and(eq(progressPhotos.organizationId, actor.orgId), eq(progressPhotos.id, id)));
  }

  // Exportación de datos del titular ---------------------------------------------

  /** Las fotos visibles del cliente (con o sin consentimiento vigente: son sus datos). */
  async exportData(orgId: string, clientId: string): Promise<{ rows: ExportRow[]; files: { fileId: string; date: string; pose: string }[] }> {
    const rows = await this.db
      .tx()
      .select()
      .from(progressPhotos)
      .where(and(eq(progressPhotos.organizationId, orgId), eq(progressPhotos.clientId, clientId), isNull(progressPhotos.deletedAt)))
      .orderBy(progressPhotos.takenOn, progressPhotos.id);
    return {
      rows: rows.map((r) => ({ fecha: r.takenOn, pose: r.pose, nota: r.notes, subida: r.createdAt.toISOString() })),
      files: rows.map((r) => ({ fileId: r.fileId, date: r.takenOn, pose: r.pose ?? 'other' })),
    };
  }
}
