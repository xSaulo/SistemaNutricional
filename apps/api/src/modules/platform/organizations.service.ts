import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { OrganizationStatus, PublicOrganization } from '@sn/shared';
import { ENV, Env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import {
  organizationBranding,
  organizations,
  organizationUsage,
  plans,
  subscriptionEvents,
  subscriptions,
} from '../../database/schema';

export interface OrganizationAccessInfo {
  id: string;
  slug: string;
  name: string;
  status: OrganizationStatus;
  trialEndsAt: Date | null;
  timezone: string;
  /** El dueño exige el segundo factor a todo el equipo (D103). */
  requireMemberMfa: boolean;
  /** Por qué está suspendida; 'non_payment' deja entrar al dueño a pagar (D132). */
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
 * crearlas con su prueba de 15 días. Corre dentro de la transacción activa.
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
      trialEndsAt: organizations.trialEndsAt,
      timezone: organizations.timezone,
      requireMemberMfa: organizations.requireMemberMfa,
      displayName: organizationBranding.displayName,
      primaryColor: organizationBranding.primaryColor,
      secondaryColor: organizationBranding.secondaryColor,
      accentColor: organizationBranding.accentColor,
      fontFamily: organizationBranding.fontFamily,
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
      trialEndsAt: r.trialEndsAt,
      timezone: r.timezone,
      requireMemberMfa: r.requireMemberMfa,
      branding: {
        displayName: r.displayName,
        logoUrl: logoUrl(r.logoFileId),
        primaryColor: r.primaryColor,
        secondaryColor: r.secondaryColor,
        accentColor: r.accentColor,
        fontFamily: r.fontFamily,
      },
    };
  }

  /** Marca de la organización (sin fila = tema base). */
  async getBranding(orgId: string): Promise<{
    displayName: string | null;
    logoFileId: string | null;
    primaryColor: string | null;
    secondaryColor: string | null;
    accentColor: string | null;
    fontFamily: string | null;
  } | null> {
    const [row] = await this.db
      .tx()
      .select({
        displayName: organizationBranding.displayName,
        logoFileId: organizationBranding.logoFileId,
        primaryColor: organizationBranding.primaryColor,
        secondaryColor: organizationBranding.secondaryColor,
        accentColor: organizationBranding.accentColor,
        fontFamily: organizationBranding.fontFamily,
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
        trialEndsAt: organizations.trialEndsAt,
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
   * Crea una organización en prueba gratis: organización, suscripción en
   * prueba con su evento y contadores. Los roles y el dueño los agrega el
   * módulo de equipo (iam). Requiere transacción de sistema.
   */
  async createTrialOrganization(input: { slug: string; name: string; actorUserId?: string | null }): Promise<OrganizationAccessInfo> {
    const tx = this.db.tx();
    const [plan] = await tx.select().from(plans).where(and(eq(plans.code, 'trial'), eq(plans.isActive, true))).limit(1);
    if (!plan) throw new Error('Falta el plan "trial": corré los catálogos (pnpm db:seed).');

    const trialEndsAt = sql<Date>`now() + make_interval(days => ${plan.trialDays})`;
    const [org] = await tx
      .insert(organizations)
      .values({ slug: input.slug, name: input.name, status: 'trial', trialEndsAt })
      .returning({
        id: organizations.id,
        slug: organizations.slug,
        name: organizations.name,
        status: organizations.status,
        trialEndsAt: organizations.trialEndsAt,
        timezone: organizations.timezone,
        requireMemberMfa: organizations.requireMemberMfa,
      });
    if (!org) throw new Error('No se pudo crear la organización.');

    const [sub] = await tx
      .insert(subscriptions)
      .values({
        organizationId: org.id,
        planId: plan.id,
        status: 'trialing',
        price: plan.priceMonthly,
        currency: plan.currency,
        trialStartsAt: sql`now()`,
        trialEndsAt: org.trialEndsAt,
      })
      .returning({ id: subscriptions.id });
    await tx.insert(subscriptionEvents).values({
      organizationId: org.id,
      subscriptionId: sub!.id,
      eventType: 'trial_started',
      actorUserId: input.actorUserId ?? null,
      details: { plan: plan.code, days: plan.trialDays },
    });
    await tx.insert(organizationUsage).values({ organizationId: org.id, usageMonth: sql`date_trunc('month', now())::date` });
    return org;
  }

  /** Exigir o no el segundo factor al equipo. Requiere transacción de sistema (sn_app no escribe organizations). */
  async setRequireMemberMfa(orgId: string, value: boolean): Promise<void> {
    await this.db.tx().update(organizations).set({ requireMemberMfa: value, updatedAt: sql`now()` }).where(eq(organizations.id, orgId));
  }
}
