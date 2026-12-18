import { Inject, Injectable } from '@nestjs/common';
import { asc, eq, sql } from 'drizzle-orm';
import type { OrganizationStatus, PublicOrganization } from '@sn/shared';
import { ENV, Env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { organizationBranding, organizations, organizationUsage } from '../../database/schema';

export interface OrganizationAccessInfo {
  id: string;
  slug: string;
  name: string;
  status: OrganizationStatus;
  timezone: string;
  /** El dueño exige el segundo factor a todo el equipo (D103). */
  requireMemberMfa: boolean;
  /** Por qué la suspendió el proveedor. */
  suspensionReason?: string | null;
}

/** Dirección pública del logo; el id del archivo en la dirección evita que el navegador muestre uno viejo. */
export function logoUrl(fileId: string | null): string | null {
  return fileId ? `/api/public/organization/logo?v=${fileId}` : null;
}

/** Subdominio de la petición: "clinica-x.tuapp.com" → "clinica-x". */
export function hostLabel(hostname: string | undefined): string | null {
  if (!hostname) return null;
  const host = hostname.toLowerCase().split(':')[0] ?? '';
  const label = host.split('.')[0] ?? '';
  return /^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])?$/.test(label) ? label : null;
}

/**
 * Organizaciones (inquilinos): resolverlas por dominio, leer su estado y
 * crearlas activas, sin prueba ni plan (D139). Corre dentro de la transacción activa.
 */
@Injectable()
export class OrganizationsService {
  constructor(
    private readonly db: DatabaseService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * Organización a la que apunta el dominio. En una instalación independiente
   * (standalone) siempre es la única organización, venga del dominio que venga.
   * Requiere una transacción de sistema (todavía no hay sesión).
   */
  async resolveFromHost(hostname: string | undefined): Promise<(OrganizationAccessInfo & { branding: PublicOrganization['branding'] }) | null> {
    const tx = this.db.tx();
    const select = {
      id: organizations.id,
      slug: organizations.slug,
      name: organizations.name,
      status: organizations.status,
      timezone: organizations.timezone,
      requireMemberMfa: organizations.requireMemberMfa,
      displayName: organizationBranding.displayName,
      logoFileId: organizationBranding.logoFileId,
    };
    const base = tx
      .select(select)
      .from(organizations)
      .leftJoin(organizationBranding, eq(organizationBranding.organizationId, organizations.id));

    let rows: Array<Awaited<typeof base>[number]>;
    if (this.env.DEPLOYMENT_MODE === 'standalone') {
      rows = this.env.STANDALONE_ORG_SLUG
        ? await base.where(eq(organizations.slug, this.env.STANDALONE_ORG_SLUG)).limit(1)
        : await base.orderBy(organizations.createdAt).limit(2);
      if (rows.length !== 1) return null;
    } else {
      const label = hostLabel(hostname);
      if (!label) return null;
      rows = await base.where(eq(organizations.slug, label)).limit(1);
    }
    const r = rows[0];
    if (!r) return null;
    return {
      id: r.id,
      slug: r.slug,
      name: r.name,
      status: r.status,
      timezone: r.timezone,
      requireMemberMfa: r.requireMemberMfa,
      branding: {
        displayName: r.displayName,
        logoUrl: logoUrl(r.logoFileId),
      },
    };
  }

  /** Marca de la organización (sin fila = tema base). */
  async getBranding(orgId: string): Promise<{
    displayName: string | null;
    logoFileId: string | null;
  } | null> {
    const [row] = await this.db
      .tx()
      .select({
        displayName: organizationBranding.displayName,
        logoFileId: organizationBranding.logoFileId,
      })
      .from(organizationBranding)
      .where(eq(organizationBranding.organizationId, orgId))
      .limit(1);
    return row ?? null;
  }

  async getAccessInfo(orgId: string): Promise<OrganizationAccessInfo | null> {
    const [row] = await this.db
      .tx()
      .select({
        id: organizations.id,
        slug: organizations.slug,
        name: organizations.name,
        status: organizations.status,
          timezone: organizations.timezone,
        requireMemberMfa: organizations.requireMemberMfa,
        suspensionReason: organizations.suspensionReason,
      })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .limit(1);
    return row ?? null;
  }

  /**
   * Crea una organización activa, sin prueba ni plan (D139): sin plan no hay
   * límites de profesionales ni de clientes. Deja sus contadores en cero. Los
   * roles y el dueño los agrega el módulo de equipo (iam). Requiere
   * transacción de sistema.
   */
  async createOrganization(input: { slug: string; name: string }): Promise<OrganizationAccessInfo> {
    const tx = this.db.tx();
    const [org] = await tx
      .insert(organizations)
      .values({ slug: input.slug, name: input.name, status: 'active' })
      .returning({
        id: organizations.id,
        slug: organizations.slug,
        name: organizations.name,
        status: organizations.status,
        timezone: organizations.timezone,
        requireMemberMfa: organizations.requireMemberMfa,
      });
    if (!org) throw new Error('No se pudo crear la organización.');
    await tx.insert(organizationUsage).values({ organizationId: org.id, usageMonth: sql`date_trunc('month', now())::date` });
    return org;
  }

  /** Organización por su dirección. Requiere transacción de sistema. */
  async findBySlug(slug: string): Promise<OrganizationAccessInfo | null> {
    const [row] = await this.db
      .tx()
      .select({
        id: organizations.id,
        slug: organizations.slug,
        name: organizations.name,
        status: organizations.status,
        timezone: organizations.timezone,
        requireMemberMfa: organizations.requireMemberMfa,
        suspensionReason: organizations.suspensionReason,
      })
      .from(organizations)
      .where(eq(organizations.slug, slug.trim().toLowerCase()))
      .limit(1);
    return row ?? null;
  }

  /**
   * Todas las organizaciones, para el proveedor: estado y lo que usan
   * (profesionales y clientes activos, de los contadores). Son pocas filas;
   * requiere transacción de sistema.
   */
  async listForProvider(): Promise<
    Array<{ slug: string; name: string; status: OrganizationStatus; suspensionReason: string | null; createdAt: Date; professionals: number; activeClients: number }>
  > {
    return this.db
      .tx()
      .select({
        slug: organizations.slug,
        name: organizations.name,
        status: organizations.status,
        suspensionReason: organizations.suspensionReason,
        createdAt: organizations.createdAt,
        professionals: sql<number>`coalesce(${organizationUsage.professionals}, 0)`.mapWith(Number),
        activeClients: sql<number>`coalesce(${organizationUsage.activeClients}, 0)`.mapWith(Number),
      })
      .from(organizations)
      .leftJoin(organizationUsage, eq(organizationUsage.organizationId, organizations.id))
      .orderBy(asc(organizations.slug));
  }

  /**
   * El proveedor suspende o reactiva una organización (D139). Suspender deja
   * fuera a todo el equipo y a los clientes, sin borrar nada. Requiere
   * transacción de sistema.
   */
  async setSuspended(orgId: string, suspended: boolean, reason?: string): Promise<void> {
    await this.db
      .tx()
      .update(organizations)
      .set(
        suspended
          ? { status: 'suspended', suspendedAt: sql`now()`, suspensionReason: reason?.trim() || null, updatedAt: sql`now()` }
          : { status: 'active', suspendedAt: null, suspensionReason: null, updatedAt: sql`now()` },
      )
      .where(eq(organizations.id, orgId));
  }

  /** Exigir o no el segundo factor al equipo. Requiere transacción de sistema (sn_app no escribe organizations). */
  async setRequireMemberMfa(orgId: string, value: boolean): Promise<void> {
    await this.db.tx().update(organizations).set({ requireMemberMfa: value, updatedAt: sql`now()` }).where(eq(organizations.id, orgId));
  }
}
