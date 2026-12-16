import { HttpStatus, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { BrandingInput, ERROR_CODES, LOGO_MAX_BYTES, PublicBranding } from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { DatabaseService } from '../../database/database.service';
import { organizationBranding } from '../../database/schema';
import { FilesService } from '../storage/files.service';
import { sniffImage } from '../storage/sniff';
import { logoUrl, OrganizationsService } from './organizations.service';

/** Marca de la organización: nombre visible, colores, fuente y logo. */
@Injectable()
export class BrandingService {
  constructor(
    private readonly db: DatabaseService,
    private readonly organizations: OrganizationsService,
    private readonly files: FilesService,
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
    const file = await this.files.create({ organizationId: actor.orgId, uploadedBy: actor.userId, purpose: 'branding', mimeType: mime, body });
    await tx
      .insert(organizationBranding)
      .values({ organizationId: actor.orgId, logoFileId: file.id })
      .onConflictDoUpdate({ target: organizationBranding.organizationId, set: { logoFileId: file.id, updatedAt: sql`now()` } });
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
  private retireFile(orgId: string, fileId: string): Promise<void> {
    return this.files.retire(orgId, fileId);
  }

  /** Logo para la pantalla pública (transacción de sistema: todavía no hay sesión). */
  async readLogo(orgId: string): Promise<{ body: Buffer; mimeType: string; fileId: string } | null> {
    const b = await this.organizations.getBranding(orgId);
    if (!b?.logoFileId) return null;
    const file = await this.files.read(orgId, b.logoFileId);
    return file ? { body: file.body, mimeType: file.mimeType, fileId: b.logoFileId } : null;
  }
}
