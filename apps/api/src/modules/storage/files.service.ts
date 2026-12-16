import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service';
import { FilePurpose, files } from '../../database/schema';
import { StorageService } from './storage.service';

export interface StoredFile {
  id: string;
  mimeType: string;
  sizeBytes: number;
  originalName: string | null;
}

/**
 * Archivos: la fila en la tabla files (metadatos) y el contenido en el
 * almacenamiento. Los demás módulos guardan y leen archivos solo por aquí.
 */
@Injectable()
export class FilesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
  ) {}

  /** Guarda el contenido y registra el archivo como listo. Corre dentro de la transacción activa. */
  async create(input: {
    organizationId: string;
    clientId?: string | null;
    uploadedBy: string | null;
    purpose: FilePurpose;
    mimeType: string;
    body: Buffer;
    originalName?: string | null;
  }): Promise<StoredFile> {
    const folder = input.purpose.replace(/_/g, '-');
    const [file] = await this.db
      .tx()
      .insert(files)
      .values({
        organizationId: input.organizationId,
        clientId: input.clientId ?? null,
        uploadedBy: input.uploadedBy,
        purpose: input.purpose,
        storageBucket: this.storage.bucket,
        storageKey: sql`'org/' || ${input.organizationId} || '/' || ${folder} || '/' || app.uuid_v7()`,
        originalName: input.originalName ?? null,
        mimeType: input.mimeType,
        sizeBytes: input.body.length,
        sha256: createHash('sha256').update(input.body).digest(),
        status: 'ready',
      })
      .returning({ id: files.id, storageKey: files.storageKey });
    await this.storage.put(file!.storageKey, input.body);
    return { id: file!.id, mimeType: input.mimeType, sizeBytes: input.body.length, originalName: input.originalName ?? null };
  }

  async metadata(orgId: string, fileId: string): Promise<(StoredFile & { status: string }) | null> {
    const [file] = await this.db
      .tx()
      .select({ id: files.id, mimeType: files.mimeType, sizeBytes: files.sizeBytes, originalName: files.originalName, status: files.status })
      .from(files)
      .where(and(eq(files.organizationId, orgId), eq(files.id, fileId)))
      .limit(1);
    return file ?? null;
  }

  /** Metadatos de varios archivos en una consulta (sin N+1). */
  async metadataMany(orgId: string, fileIds: readonly string[]): Promise<Map<string, StoredFile & { status: string }>> {
    const ids = [...new Set(fileIds)];
    if (ids.length === 0) return new Map();
    const rows = await this.db
      .tx()
      .select({ id: files.id, mimeType: files.mimeType, sizeBytes: files.sizeBytes, originalName: files.originalName, status: files.status })
      .from(files)
      .where(and(eq(files.organizationId, orgId), inArray(files.id, ids)));
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** Contenido de un archivo listo; null si no existe o fue retirado. */
  async read(orgId: string, fileId: string): Promise<{ body: Buffer; mimeType: string; originalName: string | null } | null> {
    const [file] = await this.db
      .tx()
      .select({ storageKey: files.storageKey, mimeType: files.mimeType, originalName: files.originalName, status: files.status })
      .from(files)
      .where(and(eq(files.organizationId, orgId), eq(files.id, fileId)))
      .limit(1);
    if (!file || file.status !== 'ready') return null;
    const body = await this.storage.get(file.storageKey);
    return body ? { body, mimeType: file.mimeType, originalName: file.originalName } : null;
  }

  /** Marca el archivo como borrado y quita el contenido (solo para archivos que no son clínicos, como el logo). */
  async retire(orgId: string, fileId: string): Promise<void> {
    const [old] = await this.db
      .tx()
      .update(files)
      .set({ status: 'deleted', deletedAt: sql`now()` })
      .where(and(eq(files.organizationId, orgId), eq(files.id, fileId)))
      .returning({ storageKey: files.storageKey });
    if (old) await this.storage.remove(old.storageKey).catch(() => undefined);
  }
}
