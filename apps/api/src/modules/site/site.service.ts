import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  Appointment,
  clientCreateSchema,
  ClientDetail,
  ERROR_CODES,
  Lead,
  LeadConvertInput,
  leadInputSchema,
  LeadPage,
  LeadsQuery,
  LeadStatusInput,
  PublicSite,
  SITE_RULES,
  SITE_SECTIONS,
  SiteData,
  SiteSection,
  SiteSettings,
  SOCIAL_NETWORKS,
  SocialNetwork,
} from '@sn/shared';
import { and, desc, eq, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { ENV, Env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { leads, publicSites } from '../../database/schema';
import { AppointmentsService } from '../appointments/appointments.service';
import { ClientsService } from '../clients/clients.service';
import { IamService } from '../iam/iam.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OrganizationsService } from '../platform/organizations.service';

type SiteRow = typeof publicSites.$inferSelect;
type LeadRow = typeof leads.$inferSelect;
type LeadData = z.output<typeof leadInputSchema>;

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

function cleanSections(value: unknown): SiteSection[] {
  const list = Array.isArray(value) ? value : [];
  return SITE_SECTIONS.filter((s) => list.includes(s));
}

function cleanLinks(value: unknown): Partial<Record<SocialNetwork, string>> {
  const out: Partial<Record<SocialNetwork, string>> = {};
  if (value && typeof value === 'object') {
    for (const n of SOCIAL_NETWORKS) {
      const url = (value as Record<string, unknown>)[n];
      if (typeof url === 'string' && url.startsWith('https://')) out[n] = url;
    }
  }
  return out;
}

/** Datos del sitio guardados, o los de una organización que todavía no lo configura. */
function siteData(row: SiteRow | null): SiteData {
  return {
    isPublished: row?.isPublished ?? false,
    headline: row?.headline ?? null,
    about: row?.aboutMd ?? null,
    contactEmail: row?.contactEmail ?? null,
    contactPhone: row?.contactPhone ?? null,
    whatsapp: row?.whatsapp ?? null,
    address: row?.address ?? null,
    socialLinks: cleanLinks(row?.socialLinks),
    sections: row ? cleanSections(row.sections) : [...SITE_SECTIONS],
    seoTitle: row?.seo?.title ?? null,
    seoDescription: row?.seo?.description ?? null,
  };
}

/**
 * Sitio público y solicitudes de contacto (D120 a D123). El sitio es una fila
 * por organización; las solicitudes llegan del formulario público y las
 * atiende el equipo con leads.manage.
 */
@Injectable()
export class SiteService {
  constructor(
    private readonly db: DatabaseService,
    private readonly organizations: OrganizationsService,
    private readonly appointments: AppointmentsService,
    private readonly clients: ClientsService,
    private readonly iam: IamService,
    private readonly notifications: NotificationsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private async row(orgId: string): Promise<SiteRow | null> {
    const [row] = await this.db.tx().select().from(publicSites).where(eq(publicSites.organizationId, orgId)).limit(1);
    return row ?? null;
  }

  // ---------------------------------------------------------------------------
  // Configuración (equipo)
  // ---------------------------------------------------------------------------

  async settings(actor: Actor): Promise<SiteSettings> {
    const [row, org] = [await this.row(actor.orgId), await this.organizations.getAccessInfo(actor.orgId)];
    return {
      ...siteData(row),
      publishedAt: row?.publishedAt?.toISOString() ?? null,
      updatedAt: row?.updatedAt?.toISOString() ?? null,
      url: this.env.WEB_URL_TEMPLATE.replace('{slug}', org?.slug ?? ''),
    };
  }

  async save(actor: Actor, input: SiteData): Promise<SiteSettings> {
    const current = await this.row(actor.orgId);
    // Se publica con algo que mostrar: sin titular ni texto el visitante vería una página vacía.
    if (input.isPublished && !input.headline && !input.about) {
      throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Escribí un titular o el texto de presentación antes de publicar.', {
        headline: 'Escribí un titular antes de publicar.',
      });
    }
    const publishedAt = input.isPublished ? (current?.isPublished && current.publishedAt ? current.publishedAt : new Date()) : null;
    const values = {
      isPublished: input.isPublished,
      headline: input.headline,
      aboutMd: input.about,
      contactEmail: input.contactEmail,
      contactPhone: input.contactPhone,
      whatsapp: input.whatsapp,
      address: input.address,
      socialLinks: input.socialLinks as Record<string, string>,
      sections: input.sections,
      seo: { title: input.seoTitle, description: input.seoDescription },
      publishedAt,
      updatedBy: actor.userId,
    };
    await this.db
      .tx()
      .insert(publicSites)
      .values({ organizationId: actor.orgId, ...values })
      .onConflictDoUpdate({ target: publicSites.organizationId, set: values });
    return this.settings(actor);
  }

  // ---------------------------------------------------------------------------
  // Lo que ve el visitante (sin sesión; la transacción ya tiene la organización)
  // ---------------------------------------------------------------------------

  /** El sitio publicado, o null si la organización no lo publicó. */
  async publicSite(orgId: string, orgName: string): Promise<PublicSite | null> {
    const row = await this.row(orgId);
    if (!row?.isPublished) return null;
    const data = siteData(row);
    const branding = await this.organizations.getBranding(orgId);
    const name = branding?.displayName ?? orgName;
    const services = data.sections.includes('services') ? await this.appointments.listServices(orgId, true) : [];
    return {
      name,
      headline: data.headline,
      about: data.about,
      contactEmail: data.contactEmail,
      contactPhone: data.contactPhone,
      whatsapp: data.whatsapp,
      address: data.address,
      socialLinks: data.socialLinks,
      sections: data.sections,
      seoTitle: data.seoTitle ?? name,
      seoDescription: data.seoDescription,
      services: services.map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        durationMin: s.durationMin,
        price: s.price,
        currency: s.currency,
      })),
    };
  }

  /**
   * Guarda la solicitud del formulario y avisa al equipo. Devuelve false si
   * no se guardó nada (trampa para robots o una solicitud repetida): al
   * visitante se le contesta igual, para no darle pistas a un robot.
   */
  async createLead(orgId: string, orgName: string, input: LeadData, now: Date = new Date()): Promise<boolean> {
    const site = await this.publicSite(orgId, orgName);
    if (!site || !site.sections.includes('contact_form')) throw ApiError.notFound('Este sitio no recibe solicitudes.');
    if (input.website) return false;

    const since = new Date(now.getTime() - SITE_RULES.duplicateWindowMinutes * 60_000);
    const same = [input.email ? eq(leads.email, input.email) : undefined, input.phone ? eq(leads.phone, input.phone) : undefined].filter(
      (c): c is NonNullable<typeof c> => !!c,
    );
    const [dup] = await this.db
      .tx()
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.organizationId, orgId), sql`${leads.createdAt} >= ${since}`, or(...same)))
      .limit(1);
    if (dup) return false;

    // Un servicio que no está visible (o de otra organización) no se guarda.
    const serviceId = input.serviceId && site.services.some((s) => s.id === input.serviceId) ? input.serviceId : null;
    const [row] = await this.db
      .tx()
      .insert(leads)
      .values({
        organizationId: orgId,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        message: input.message,
        serviceId,
        source: 'public_site',
        consentContact: true,
      })
      .returning({ id: leads.id });

    for (const userId of await this.iam.userIdsWithPermission(orgId, 'leads.manage')) {
      await this.notifications.notify({
        orgId,
        userId,
        category: 'system',
        title: 'Nueva solicitud desde el sitio',
        body: `${input.fullName} dejó sus datos en el sitio.`,
        url: '/app/interesados',
        dedupeKey: `lead:${row!.id}:${userId}`,
      });
    }
    return true;
  }

  // ---------------------------------------------------------------------------
  // Solicitudes (equipo)
  // ---------------------------------------------------------------------------

  private async toLeads(orgId: string, rows: LeadRow[]): Promise<Lead[]> {
    const serviceIds = new Set(rows.map((r) => r.serviceId).filter(Boolean));
    const serviceNames = serviceIds.size
      ? new Map((await this.appointments.listServices(orgId, false)).map((s) => [s.id, s.name]))
      : new Map<string, string>();
    const handlers = await this.iam.namesByUser(orgId, rows.map((r) => r.handledBy));
    return rows.map((r) => ({
      id: r.id,
      fullName: r.fullName,
      email: r.email,
      phone: r.phone,
      message: r.message,
      serviceId: r.serviceId,
      serviceName: r.serviceId ? (serviceNames.get(r.serviceId) ?? null) : null,
      source: r.source,
      status: r.status,
      convertedClientId: r.convertedClientId,
      handledByName: r.handledBy ? (handlers.get(r.handledBy) ?? null) : null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  async list(actor: Actor, query: LeadsQuery): Promise<LeadPage> {
    const cursor = decodeCursor(query.cursor);
    const rows = await this.db
      .tx()
      .select()
      .from(leads)
      .where(
        and(
          eq(leads.organizationId, actor.orgId),
          query.status === 'all' ? undefined : eq(leads.status, query.status),
          cursor ? sql`(${leads.createdAt}, ${leads.id}) < (${cursor[0]}::timestamptz, ${cursor[1]}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(leads.createdAt), desc(leads.id))
      .limit(SITE_RULES.pageSize + 1);
    const page = rows.slice(0, SITE_RULES.pageSize);
    const last = page[page.length - 1];
    return {
      items: await this.toLeads(actor.orgId, page),
      nextCursor: rows.length > SITE_RULES.pageSize && last ? encodeCursor(last.createdAt, last.id) : null,
    };
  }

  /** Solicitudes nuevas sin atender (para el contador del menú); se cuenta hasta 100. */
  async newCount(actor: Actor): Promise<number> {
    const res = await this.db.tx().execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM (
        SELECT 1 FROM ${leads} WHERE ${leads.organizationId} = ${actor.orgId} AND ${leads.status} = 'new' LIMIT 100
      ) s`);
    return res.rows[0]?.n ?? 0;
  }

  private async lockLead(orgId: string, id: string): Promise<LeadRow> {
    const [row] = await this.db
      .tx()
      .select()
      .from(leads)
      .where(and(eq(leads.organizationId, orgId), eq(leads.id, id)))
      .for('update')
      .limit(1);
    if (!row) throw ApiError.notFound('No encontramos esa solicitud.');
    return row;
  }

  async setStatus(actor: Actor, id: string, input: LeadStatusInput): Promise<Lead> {
    const row = await this.lockLead(actor.orgId, id);
    if (row.status === 'converted') {
      throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Esta solicitud ya es un cliente; no se le cambia el estado.');
    }
    const [updated] = await this.db
      .tx()
      .update(leads)
      .set({ status: input.status, handledBy: actor.userId })
      .where(and(eq(leads.organizationId, actor.orgId), eq(leads.id, id)))
      .returning();
    return (await this.toLeads(actor.orgId, [updated!]))[0]!;
  }

  /**
   * Crea el cliente con los datos de la solicitud y deja la solicitud ligada a
   * él, como prospecto (pasa a activo con su primera consulta). Con cita
   * (D154) es el cierre: quien atiende la cita queda como su profesional
   * principal si quien cierra ve a todos los clientes, y la cita queda
   * confirmada. Todo va en la misma transacción: si la hora ya no está libre,
   * no se crea nada.
   */
  async convert(
    actor: Actor,
    id: string,
    input: LeadConvertInput,
  ): Promise<{ lead: Lead; client: ClientDetail; appointment: Appointment | null }> {
    if (!actor.permissions.has('clients.write')) throw ApiError.forbidden('Necesitás permiso para crear clientes.');
    const booking = input.appointment ?? null;
    if (booking && !actor.permissions.has('appointments.manage')) throw ApiError.forbidden('Necesitás permiso para agendar citas.');
    const row = await this.lockLead(actor.orgId, id);
    if (row.status === 'converted') {
      throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Esta solicitud ya es un cliente.');
    }
    const client = await this.clients.create(
      actor,
      clientCreateSchema.parse({
        firstName: input.firstName,
        lastName: input.lastName,
        email: input.email !== undefined ? input.email : row.email,
        phone: input.phone !== undefined ? input.phone : row.phone,
        status: 'prospect',
        primaryMembershipId: booking?.membershipId,
      }),
      { source: 'public_site' },
    );
    const appointment = booking ? await this.appointments.create(actor, { ...booking, clientId: client.id }) : null;
    const [updated] = await this.db
      .tx()
      .update(leads)
      .set({ status: 'converted', convertedClientId: client.id, handledBy: actor.userId })
      .where(and(eq(leads.organizationId, actor.orgId), eq(leads.id, id)))
      .returning();
    return { lead: (await this.toLeads(actor.orgId, [updated!]))[0]!, client, appointment };
  }

  // ---------------------------------------------------------------------------
  // Exportación del titular y limpieza
  // ---------------------------------------------------------------------------

  /** La solicitud con la que llegó el cliente, si llegó por el sitio. */
  async exportData(orgId: string, clientId: string): Promise<Array<Record<string, unknown>>> {
    const rows = await this.db
      .tx()
      .select({
        fecha: leads.createdAt,
        nombre: leads.fullName,
        correo: leads.email,
        telefono: leads.phone,
        mensaje: leads.message,
        origen: leads.source,
        aceptoSerContactado: leads.consentContact,
      })
      .from(leads)
      .where(and(eq(leads.organizationId, orgId), eq(leads.convertedClientId, clientId)))
      .orderBy(leads.createdAt);
    return rows.map((r) => ({ ...r, fecha: r.fecha.toISOString() }));
  }

  /**
   * Borra las solicitudes que no llegaron a nada (D123): descartadas hace más
   * de 90 días y nuevas o contactadas de hace más de un año. Las convertidas
   * se quedan con el cliente. Lo corre el trabajador una vez al día.
   */
  async purgeStale(now: Date = new Date()): Promise<number> {
    const discardedBefore = new Date(now.getTime() - SITE_RULES.purgeDiscardedDays * 86_400_000);
    const openBefore = new Date(now.getTime() - SITE_RULES.purgeOpenDays * 86_400_000);
    return this.db.asSystem(async (tx) => {
      const res = await tx.execute(sql`
        DELETE FROM ${leads} l
         WHERE (l.organization_id, l.id) IN (
                 SELECT q.organization_id, q.id FROM ${leads} q
                  WHERE (q.status = 'discarded' AND q.updated_at < ${discardedBefore})
                     OR (q.status IN ('new', 'contacted') AND q.created_at < ${openBefore})
                  LIMIT 1000
                  FOR UPDATE SKIP LOCKED)`);
      return res.rowCount ?? 0;
    });
  }
}
