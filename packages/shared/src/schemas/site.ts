import { z } from 'zod';
import { appointmentCreateSchema } from './appointments';
import { clientCreateSchema } from './clients';

/**
 * Sitio público y solicitudes de contacto (D120 a D123). Cada organización
 * tiene una página de presentación en su dirección; el visitante deja sus
 * datos en el formulario y el equipo atiende la solicitud desde
 * «Interesados», donde puede convertirla en cliente.
 */

export const SITE_SECTIONS = ['services', 'contact_form'] as const;
export type SiteSection = (typeof SITE_SECTIONS)[number];
export const SITE_SECTION_LABELS: Record<SiteSection, string> = {
  services: 'Servicios',
  contact_form: 'Formulario de contacto',
};

export const SOCIAL_NETWORKS = ['instagram', 'facebook', 'tiktok', 'youtube', 'website'] as const;
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number];
export const SOCIAL_NETWORK_LABELS: Record<SocialNetwork, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  website: 'Otro sitio web',
};

export const SITE_RULES = {
  headlineMax: 160,
  aboutMax: 4000,
  seoTitleMax: 70,
  seoDescriptionMax: 160,
  leadMessageMax: 1000,
  /** Envíos del formulario por dirección IP y minuto. */
  leadsPerMinute: 5,
  /** Un mismo correo o teléfono no abre otra solicitud antes de esto. */
  duplicateWindowMinutes: 10,
  /** El trabajador borra las descartadas a los 90 días y las que nadie convirtió al año. */
  purgeDiscardedDays: 90,
  purgeOpenDays: 365,
  pageSize: 25,
} as const;

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: 'Es demasiado largo.' })
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

const optionalEmail = z
  .string()
  .trim()
  .toLowerCase()
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional()
  .refine((v) => v == null || z.email().safeParse(v).success, { error: 'El correo no es válido.' })
  .transform((v) => v ?? null);

/** Teléfono o WhatsApp: dígitos, espacios, guiones, paréntesis y un + al inicio. */
const optionalPhone = optional(40).refine((v) => v == null || /^\+?[\d\s().-]{6,40}$/.test(v), {
  error: 'Escribí solo el número (puede empezar con +).',
});

/** https://, un dominio con punto y, si acaso, la ruta; sin usuario ni contraseña. */
const HTTPS_URL = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:\d{1,5})?(\/[^\s"'<>]*)?$/i;

/** Solo direcciones https: el sitio no enlaza a javascript: ni a páginas sin cifrar. */
const httpsUrl = z
  .string()
  .trim()
  .max(300, { error: 'Es demasiado largo.' })
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional()
  .refine((v) => v == null || HTTPS_URL.test(v), { error: 'Escribí la dirección completa, empezando con https://' })
  .transform((v) => v ?? null);

export const socialLinksSchema = z
  .object(Object.fromEntries(SOCIAL_NETWORKS.map((n) => [n, httpsUrl])) as Record<SocialNetwork, typeof httpsUrl>)
  .partial()
  .default({})
  .transform((v) => Object.fromEntries(Object.entries(v).filter(([, url]) => url)) as Partial<Record<SocialNetwork, string>>);

export const siteInputSchema = z.object({
  isPublished: z.boolean().default(false),
  headline: optional(SITE_RULES.headlineMax),
  about: optional(SITE_RULES.aboutMax),
  contactEmail: optionalEmail,
  contactPhone: optionalPhone,
  whatsapp: optionalPhone,
  address: optional(300),
  socialLinks: socialLinksSchema,
  sections: z
    .array(z.enum(SITE_SECTIONS))
    .max(10)
    .default([...SITE_SECTIONS])
    .transform((v) => SITE_SECTIONS.filter((s) => v.includes(s))),
  seoTitle: optional(SITE_RULES.seoTitleMax),
  seoDescription: optional(SITE_RULES.seoDescriptionMax),
});
export type SiteInput = z.input<typeof siteInputSchema>;
export type SiteData = z.output<typeof siteInputSchema>;

/** Lo que edita el equipo. */
export interface SiteSettings extends SiteData {
  publishedAt: string | null;
  updatedAt: string | null;
  /** Dirección donde se ve el sitio. */
  url: string;
}

export interface PublicSiteService {
  id: string;
  name: string;
  description: string | null;
  durationMin: number | null;
  price: string | null;
  currency: string | null;
}

/** Lo que ve el visitante: solo lo publicado y las secciones que eligió la organización. */
export interface PublicSite {
  name: string;
  headline: string | null;
  about: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  whatsapp: string | null;
  address: string | null;
  socialLinks: Partial<Record<SocialNetwork, string>>;
  sections: SiteSection[];
  seoTitle: string;
  seoDescription: string | null;
  services: PublicSiteService[];
}

// Solicitudes -------------------------------------------------------------------

export const LEAD_STATUSES = ['new', 'contacted', 'converted', 'discarded'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'Nueva',
  contacted: 'Contactada',
  converted: 'Ya es cliente',
  discarded: 'Descartada',
};

/** Formulario del sitio. `website` es una trampa para robots: una persona no la ve ni la llena. */
export const leadInputSchema = z
  .object({
    fullName: z
      .string({ error: 'Escribí tu nombre.' })
      .trim()
      .min(2, { error: 'Escribí tu nombre.' })
      .max(120, { error: 'Es demasiado largo.' }),
    email: optionalEmail,
    phone: optionalPhone,
    message: optional(SITE_RULES.leadMessageMax),
    serviceId: z
      .uuid()
      .nullish()
      .or(z.literal('').transform(() => null))
      .transform((v) => v ?? null),
    consentContact: z.literal(true, { error: 'Necesitamos tu permiso para contactarte.' }),
    website: z.string().max(300).optional(),
  })
  .refine((v) => v.email || v.phone, { error: 'Dejanos un correo o un teléfono.', path: ['email'] });
export type LeadInput = z.input<typeof leadInputSchema>;

export const leadsQuerySchema = z.object({
  status: z.enum([...LEAD_STATUSES, 'all']).default('new'),
  cursor: z.string().max(200).optional(),
});
export type LeadsQuery = z.infer<typeof leadsQuerySchema>;

export const leadStatusSchema = z.object({
  status: z.enum(['new', 'contacted', 'discarded']),
});
export type LeadStatusInput = z.infer<typeof leadStatusSchema>;

/**
 * Pasar la solicitud a cliente. El correo y el teléfono, si no vienen, son los
 * de la solicitud. Con `appointment` es el cierre (D154): el cliente queda
 * activo y con su primera cita confirmada, todo en un solo paso.
 */
export const leadConvertSchema = z.object({
  firstName: clientCreateSchema.shape.firstName,
  lastName: clientCreateSchema.shape.lastName,
  email: clientCreateSchema.shape.email,
  phone: clientCreateSchema.shape.phone,
  appointment: appointmentCreateSchema.omit({ clientId: true }).nullish(),
});
export type LeadConvertInput = z.infer<typeof leadConvertSchema>;

export interface Lead {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  message: string | null;
  serviceId: string | null;
  serviceName: string | null;
  source: string;
  status: LeadStatus;
  convertedClientId: string | null;
  handledByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LeadPage {
  items: Lead[];
  nextCursor: string | null;
}

/** Divide un nombre completo en nombre y apellidos para proponerlos al convertir. */
export function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return { firstName: words[0] ?? '', lastName: '' };
  if (words.length === 2) return { firstName: words[0]!, lastName: words[1]! };
  // Con tres palabras o más, las dos últimas suelen ser los apellidos.
  return { firstName: words.slice(0, -2).join(' '), lastName: words.slice(-2).join(' ') };
}
