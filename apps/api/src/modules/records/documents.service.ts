import { HttpStatus, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { ClientDocument, DOCUMENT_MAX_BYTES, DocumentUploadQuery, ERROR_CODES } from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { DatabaseService } from '../../database/database.service';
import { clientDocuments } from '../../database/schema';
import { AuditService } from '../audit/audit.service';
import { ClientsService } from '../clients/clients.service';
import { IamService } from '../iam/iam.service';
import { FilesService } from '../storage/files.service';
import { sniffFile } from '../storage/sniff';

type Row = typeof clientDocuments.$inferSelect;

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
  requestId?: string;
}

/** Nombre de archivo seguro para la descarga (sin rutas ni caracteres de control). */
function safeFileName(name: string | null, fallback: string, mime: string): string {
  const ext = mime === 'application/pdf' ? '.pdf' : mime === 'image/png' ? '.png' : mime === 'image/webp' ? '.webp' : '.jpg';
  const base = (name ?? fallback)
    .replace(/^.*[\\/]/, '')
    .replace(/[\u0000-\u001f"\\]/g, '')
    .trim()
    .slice(0, 150);
  if (!base) return `documento${ext}`;
  return /\.[a-z0-9]{2,5}$/i.test(base) ? base : `${base}${ext}`;
}

/**
 * Documentos del expediente (exámenes, referencias, consentimientos firmados).
 * El contenido se guarda por el servicio de archivos; aquí quedan el título,
 * la categoría y la fecha. Retirar un documento lo oculta, no lo borra.
 */
@Injectable()
export class DocumentsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly files: FilesService,
    private readonly iam: IamService,
    private readonly audit: AuditService,
  ) {}

  private async toDtos(orgId: string, rows: Row[]): Promise<ClientDocument[]> {
    const [meta, names] = await Promise.all([
      this.files.metadataMany(orgId, rows.map((r) => r.fileId)),
      this.iam.namesByUser(orgId, rows.map((r) => r.uploadedBy)),
    ]);
    return rows.map((r) => {
      const f = meta.get(r.fileId);
      return {
        id: r.id,
        category: r.category as ClientDocument['category'],
        title: r.title,
        documentDate: r.documentDate ?? null,
        notes: r.notes ?? null,
        fileName: f?.originalName ?? null,
        mimeType: f?.mimeType ?? 'application/octet-stream',
        sizeBytes: f?.sizeBytes ?? 0,
        uploadedByName: r.uploadedBy ? (names.get(r.uploadedBy) ?? null) : null,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async list(actor: Actor, clientId: string): Promise<ClientDocument[]> {
    await this.clients.assertAccess(actor, clientId);
    const rows = await this.db
      .tx()
      .select()
      .from(clientDocuments)
      .where(and(eq(clientDocuments.organizationId, actor.orgId), eq(clientDocuments.clientId, clientId), isNull(clientDocuments.deletedAt)))
      .orderBy(desc(clientDocuments.createdAt))
      .limit(500);
    return this.toDtos(actor.orgId, rows);
  }

  async upload(actor: Actor, clientId: string, query: DocumentUploadQuery, body: unknown): Promise<ClientDocument> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    if (!Buffer.isBuffer(body) || body.length === 0) {
      throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Subí un PDF o una imagen (PNG, JPG o WEBP).');
    }
    if (body.length > DOCUMENT_MAX_BYTES) {
      throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'El documento puede pesar hasta 10 MB.');
    }
    const mime = sniffFile(body);
    if (!mime) throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Subí un PDF o una imagen (PNG, JPG o WEBP).');
    const file = await this.files.create({
      organizationId: actor.orgId,
      clientId,
      uploadedBy: actor.userId,
      purpose: 'client_document',
      mimeType: mime,
      body,
      originalName: query.fileName ? safeFileName(query.fileName, query.title, mime) : null,
    });
    const [row] = await this.db
      .tx()
      .insert(clientDocuments)
      .values({
        organizationId: actor.orgId,
        clientId,
        fileId: file.id,
        category: query.category,
        title: query.title,
        documentDate: query.documentDate ?? null,
        notes: query.notes ?? null,
        uploadedBy: actor.userId,
      })
      .returning();
    const [dto] = await this.toDtos(actor.orgId, [row!]);
    return dto!;
  }

  private async row(orgId: string, clientId: string, id: string): Promise<Row> {
    const [row] = await this.db
      .tx()
      .select()
      .from(clientDocuments)
      .where(and(eq(clientDocuments.organizationId, orgId), eq(clientDocuments.clientId, clientId), eq(clientDocuments.id, id), isNull(clientDocuments.deletedAt)))
      .limit(1);
    if (!row) throw ApiError.notFound('No encontramos ese documento.');
    return row;
  }

  /** Existe y pertenece al cliente (lo usan los consentimientos para la evidencia en papel). */
  async fileIdOf(actor: Actor, clientId: string, documentId: string): Promise<string> {
    return (await this.row(actor.orgId, clientId, documentId)).fileId;
  }

  /** Contenido para descargar. La lectura queda en la bitácora. */
  async download(actor: Actor, clientId: string, id: string, meta: RequestMeta): Promise<{ body: Buffer; mimeType: string; fileName: string }> {
    await this.clients.assertAccess(actor, clientId);
    const doc = await this.row(actor.orgId, clientId, id);
    const file = await this.files.read(actor.orgId, doc.fileId);
    if (!file) throw ApiError.notFound('El archivo de este documento no está disponible.');
    await this.audit.record({
      organizationId: actor.orgId,
      actorUserId: actor.userId,
      action: 'read',
      entityType: 'client_documents',
      entityId: id,
      clientId,
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return { body: file.body, mimeType: file.mimeType, fileName: safeFileName(file.originalName, doc.title, file.mimeType) };
  }

  /** Retirar: deja de verse en el expediente, pero el registro y el archivo se conservan. */
  async retire(actor: Actor, clientId: string, id: string): Promise<void> {
    await this.clients.assertAccess(actor, clientId, { writable: true });
    await this.row(actor.orgId, clientId, id);
    await this.db
      .tx()
      .update(clientDocuments)
      .set({ deletedAt: sql`now()` })
      .where(and(eq(clientDocuments.organizationId, actor.orgId), eq(clientDocuments.id, id)));
  }
}
