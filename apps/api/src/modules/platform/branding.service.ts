import { createHash } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { BrandingInput, ERROR_CODES, LOGO_MAX_BYTES, LOGO_MIME_TYPES, PublicBranding } from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { DatabaseService } from '../../database/database.service';
import { files, organizationBranding } from '../../database/schema';
import { StorageService } from '../storage/storage.service';
import { logoUrl, OrganizationsService } from './organizations.service';

type LogoMime = (typeof LOGO_MIME_TYPES)[number];

/** Reconoce el formato por los primeros bytes; no se confía en el tipo que manda el navegador. */
export function sniffImage(buf: Buffer): LogoMime | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

/** Marca de la organización: nombre visible, colores, fuente y logo. */
@Injectable()
export class BrandingService {
  constructor(
    private readonly db: DatabaseService,
    private readonly organizations: OrganizationsService,
    private readonly storage: StorageService,
  ) {}

  async get(orgId: string): Promise<PublicBranding> {
    const b = await this.organizations.getBranding(orgId);
    return {
      displayName: b?.displayName ?? null,
      logoUrl: logoUrl(b?.logoFileId ?? null),
      primaryColor: b?.primaryColor ?? null,
      secondaryColor: b?.secondaryColor ?? null,
      accentColor: b?.accentColor ?? null,
      fontFamily: b?.fontFamily ?? null,
    };
  }

  async update(orgId: string, input: BrandingInput): Promise<PublicBranding> {
    const set: Partial<typeof organizationBranding.$inferInsert> = {};
    for (const key of ['displayName', 'primaryColor', 'secondaryColor', 'accentColor', 'fontFamily'] as const) {
      if (input[key] !== undefined) set[key] = input[key];
    }
    await this.db
      .tx()
      .insert(organizationBranding)
      .values({ organizationId: orgId, ...set })
      .onConflictDoUpdate({ target: organizationBranding.organizationId, set: { ...set, updatedAt: sql`now()` } });
    return this.get(orgId);
  }

  /** Guarda el logo nuevo y retira el anterior. */
  async setLogo(actor: Actor, body: unknown): Promise<PublicBranding> {
    if (!Buffer.isBuffer(body) || body.length === 0) {
      throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Subí una imagen PNG, JPG o WEBP.');
    }
    if (body.length > LOGO_MAX_BYTES) {
      throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'El logo puede pesar hasta 1 MB.');
    }
    const mime = sniffImage(body);
    if (!mime) throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Subí una imagen PNG, JPG o WEBP.');

    const tx = this.db.tx();
    const previous = await this.organizations.getBranding(actor.orgId);
    const [file] = await tx
      .insert(files)
      .values({
        organizationId: actor.orgId,
        uploadedBy: actor.userId,
        purpose: 'branding',
        storageBucket: this.storage.bucket,
        storageKey: sql`'org/' || ${actor.orgId} || '/branding/' || app.uuid_v7()`,
        mimeType: mime,
        sizeBytes: body.length,
        sha256: createHash('sha256').update(body).digest(),
        status: 'ready',
      })
      .returning({ id: files.id, storageKey: files.storageKey });
    await this.storage.put(file!.storageKey, body);
    await tx
      .insert(organizationBranding)
      .values({ organizationId: actor.orgId, logoFileId: file!.id })
      .onConflictDoUpdate({ target: organizationBranding.organizationId, set: { logoFileId: file!.id, updatedAt: sql`now()` } });
    if (previous?.logoFileId) await this.retireFile(actor.orgId, previous.logoFileId);
    return this.get(actor.orgId);
  }

  async removeLogo(actor: Actor): Promise<PublicBranding> {
    const previous = await this.organizations.getBranding(actor.orgId);
    if (previous?.logoFileId) {
      await this.db
        .tx()
        .update(organizationBranding)
        .set({ logoFileId: null, updatedAt: sql`now()` })
        .where(eq(organizationBranding.organizationId, actor.orgId));
      await this.retireFile(actor.orgId, previous.logoFileId);
    }
    return this.get(actor.orgId);
  }

  /** El logo viejo queda marcado como borrado; el contenido se elimina del almacenamiento. */
  private async retireFile(orgId: string, fileId: string): Promise<void> {
    const [old] = await this.db
      .tx()
      .update(files)
      .set({ status: 'deleted', deletedAt: sql`now()` })
      .where(and(eq(files.organizationId, orgId), eq(files.id, fileId)))
      .returning({ storageKey: files.storageKey });
    if (old) await this.storage.remove(old.storageKey).catch(() => undefined);
  }

  /** Logo para la pantalla pública (transacción de sistema: todavía no hay sesión). */
  async readLogo(orgId: string): Promise<{ body: Buffer; mimeType: string; fileId: string } | null> {
    const b = await this.organizations.getBranding(orgId);
    if (!b?.logoFileId) return null;
    const [file] = await this.db
      .tx()
      .select({ storageKey: files.storageKey, mimeType: files.mimeType, status: files.status })
      .from(files)
      .where(and(eq(files.organizationId, orgId), eq(files.id, b.logoFileId)))
      .limit(1);
    if (!file || file.status !== 'ready') return null;
    const body = await this.storage.get(file.storageKey);
    return body ? { body, mimeType: file.mimeType, fileId: b.logoFileId } : null;
  }
}
