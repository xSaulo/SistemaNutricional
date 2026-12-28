import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readZip } from '../src/common/zip/zip';
import { PrivacyService } from '../src/modules/privacy/privacy.service';
import { SiteService } from '../src/modules/site/site.service';
import { browser, createTestApp, db, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization } from './helpers';

interface Note {
  title: string;
  category: string;
  data: { url?: string };
}

async function siteNotes(b: Browser): Promise<Note[]> {
  const res = await b.get('/notifications?limit=50');
  expect(res.status).toBe(200);
  return (res.body.items as Note[]).filter((n) => n.title === 'Nueva solicitud desde el sitio');
}

const SITE = {
  isPublished: true,
  headline: 'Nutrición y entrenamiento en Heredia',
  about: 'Atendemos con cita.\n\nTambién en línea.',
  contactEmail: 'hola@ejemplo.test',
  whatsapp: '+506 8888 0000',
  socialLinks: { instagram: 'https://instagram.com/ejemplo', facebook: '' },
  sections: ['services', 'contact_form'],
  seoTitle: 'Clínica de ejemplo',
};

describe('Sitio público y solicitudes de contacto', () => {
  let app: INestApplication;
  let slug: string;
  let owner: Browser;
  let nutri: Browser;
  let assistant: Browser;
  let other: Browser;
  let visitor: Browser;
  let serviceId: string;
  let hiddenServiceId: string;
  let leadId: string;
  let nutriId: string;

  beforeAll(async () => {
    app = await createTestApp();
    slug = uniq('sitio');
    owner = await newOrganization(app, slug);
    const n = await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`);
    nutri = n.b;
    nutriId = n.membershipId;
    assistant = (await inviteAndAccept(app, owner, slug, 'assistant', `asist-${slug}@prueba.test`)).b;
    other = await newOrganization(app, uniq('sitio-otra'));
    visitor = browser(app, slug);
    serviceId = (await owner.post('/services', { name: 'Consulta inicial', durationMin: 60, price: 25000, currency: 'crc' })).body[0].id;
    const hidden = await owner.post('/services', { name: 'Interno', isVisible: false });
    hiddenServiceId = hidden.body.find((s: { name: string }) => s.name === 'Interno').id;
  });
  afterAll(async () => {
    await app?.close();
  });

  it('sin publicar, la dirección no muestra sitio ni recibe solicitudes', async () => {
    expect((await visitor.get('/public/site')).status).toBe(404);
    const res = await visitor.post('/public/leads', { fullName: 'Ana Pérez', email: 'ana@prueba.test', consentContact: true });
    expect(res.status).toBe(404);
    const settings = await owner.get('/site');
    expect(settings.status).toBe(200);
    expect(settings.body).toMatchObject({ isPublished: false, sections: ['services', 'contact_form'], publishedAt: null });
    expect(settings.body.url).toContain(slug);
  });

  it('solo quien configura la organización edita el sitio', async () => {
    expect((await nutri.get('/site')).status).toBe(403);
    expect((await assistant.put('/site', SITE)).status).toBe(403);
    const empty = await owner.put('/site', { isPublished: true });
    expect(empty.status).toBe(400);
    const badLink = await owner.put('/site', { ...SITE, socialLinks: { instagram: 'javascript:alert(1)' } });
    expect(badLink.status).toBe(400);
  });

  it('publicar muestra el sitio con los servicios visibles', async () => {
    const res = await owner.put('/site', SITE);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.publishedAt).toBeTruthy();
    expect(res.body.socialLinks).toEqual({ instagram: 'https://instagram.com/ejemplo' });

    const pub = await visitor.get('/public/site');
    expect(pub.status).toBe(200);
    expect(pub.body).toMatchObject({
      headline: SITE.headline,
      about: SITE.about,
      whatsapp: SITE.whatsapp,
      seoTitle: 'Clínica de ejemplo',
      sections: ['services', 'contact_form'],
    });
    expect(pub.body.services.map((s: { name: string }) => s.name)).toEqual(['Consulta inicial']);
    // Lo público no lleva datos internos.
    expect(pub.body).not.toHaveProperty('updatedBy');
    expect(pub.body.services[0]).not.toHaveProperty('isVisible');
  });

  it('el visitante deja sus datos y avisa a quienes atienden solicitudes', async () => {
    const noConsent = await visitor.post('/public/leads', { fullName: 'Ana Pérez', email: 'ana@prueba.test' });
    expect(noConsent.status).toBe(400);
    const noContact = await visitor.post('/public/leads', { fullName: 'Ana Pérez', consentContact: true });
    expect(noContact.status).toBe(400);

    const res = await visitor.post('/public/leads', {
      fullName: 'Ana María Pérez Solís',
      email: 'ana@prueba.test',
      phone: '8888-1111',
      message: 'Quiero bajar de peso.',
      serviceId,
      consentContact: true,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(202);

    const list = await assistant.get('/leads');
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ fullName: 'Ana María Pérez Solís', status: 'new', serviceName: 'Consulta inicial', source: 'public_site' });
    leadId = list.body.items[0].id;
    expect((await assistant.get('/leads/new-count')).body).toEqual({ count: 1 });

    expect(await siteNotes(owner)).toHaveLength(1);
    expect(await siteNotes(nutri)).toHaveLength(1);
    expect(await siteNotes(assistant)).toHaveLength(1);
    expect(await siteNotes(other)).toHaveLength(0);
  });

  it('la trampa para robots y los envíos repetidos no crean solicitudes', async () => {
    const bot = await visitor.post('/public/leads', { fullName: 'Robot', email: 'bot@prueba.test', consentContact: true, website: 'https://spam.test' });
    expect(bot.status).toBe(202);
    const again = await visitor.post('/public/leads', { fullName: 'Ana Pérez', email: 'ANA@prueba.test', consentContact: true });
    expect(again.status).toBe(202);
    // Un servicio oculto no se guarda.
    const hidden = await visitor.post('/public/leads', { fullName: 'Luis Mora', phone: '+506 7000 0000', serviceId: hiddenServiceId, consentContact: true });
    expect(hidden.status).toBe(202);
    const list = await owner.get('/leads?status=all');
    expect(list.body.items.map((l: { fullName: string }) => l.fullName)).toEqual(['Luis Mora', 'Ana María Pérez Solís']);
    expect(list.body.items[0].serviceId).toBeNull();
  });

  it('otra organización no ve las solicitudes ni puede tocarlas', async () => {
    expect((await other.get('/leads')).body.items).toHaveLength(0);
    expect((await other.patch(`/leads/${leadId}`, { status: 'contacted' })).status).toBe(404);
    expect((await other.post(`/leads/${leadId}/convert`, { firstName: 'Ana', lastName: 'Pérez' })).status).toBe(404);
  });

  it('cambiar el estado y convertir la solicitud en cliente prospecto', async () => {
    const contacted = await assistant.patch(`/leads/${leadId}`, { status: 'contacted' });
    expect(contacted.status).toBe(200);
    expect(contacted.body).toMatchObject({ status: 'contacted' });
    expect(contacted.body.handledByName).toBeTruthy();
    expect((await assistant.get('/leads/new-count')).body).toEqual({ count: 1 });

    const converted = await assistant.post(`/leads/${leadId}/convert`, { firstName: 'Ana María', lastName: 'Pérez Solís' });
    expect(converted.status, JSON.stringify(converted.body)).toBe(200);
    expect(converted.body.lead).toMatchObject({ status: 'converted', convertedClientId: converted.body.client.id });
    expect(converted.body.client).toMatchObject({ firstName: 'Ana María', lastName: 'Pérez Solís', email: 'ana@prueba.test', status: 'prospect' });
    const [row] = (
      await db(app).asSystem((tx) => tx.execute<{ source: string }>(sql`SELECT source FROM clients WHERE id = ${converted.body.client.id}`))
    ).rows;
    expect(row!.source).toBe('public_site');

    expect((await assistant.post(`/leads/${leadId}/convert`, { firstName: 'Ana', lastName: 'Pérez' })).status).toBe(409);
    expect((await assistant.patch(`/leads/${leadId}`, { status: 'new' })).status).toBe(409);
  });

  it('la solicitud va en la exportación de datos del cliente', async () => {
    const lead = (await owner.get('/leads?status=converted')).body.items[0];
    const [org] = (
      await db(app).asSystem((tx) => tx.execute<{ organization_id: string }>(sql`SELECT organization_id FROM leads WHERE id = ${lead.id}`))
    ).rows;
    const privacy = app.get(PrivacyService);
    const zip = readZip(
      (await db(app).asSystem(() => privacy.buildClientArchive(org!.organization_id, lead.convertedClientId, new Date()), { orgId: org!.organization_id })).body,
    );
    const data = JSON.parse(zip.get('datos.json')!.toString('utf8'));
    expect(data.solicitud_desde_el_sitio).toHaveLength(1);
    expect(data.solicitud_desde_el_sitio[0]).toMatchObject({ nombre: 'Ana María Pérez Solís', mensaje: 'Quiero bajar de peso.', aceptoSerContactado: true });
  });

  it('el trabajador borra las descartadas viejas y las que nadie atendió en un año', async () => {
    const luis = (await owner.get('/leads?status=new')).body.items[0];
    expect((await owner.patch(`/leads/${luis.id}`, { status: 'discarded' })).status).toBe(200);
    const site = app.get(SiteService);
    // Hoy no borra nada: la descartada es de hoy.
    expect(await site.purgeStale()).toBe(0);
    const later = new Date(Date.now() + 91 * 86_400_000);
    expect(await site.purgeStale(later)).toBeGreaterThanOrEqual(1);
    const all = await owner.get('/leads?status=all');
    expect(all.body.items.map((l: { fullName: string }) => l.fullName)).toEqual(['Ana María Pérez Solís']);
  });

  it('cerrar y agendar: cliente prospecto con su cita confirmada, sin acceso al portal; pasa a activo con su primera consulta', async () => {
    const [org] = (await db(app).asSystem((tx) => tx.execute<{ id: string }>(sql`SELECT id FROM organizations WHERE slug = ${slug}`))).rows;
    const newLead = async (fullName: string, email: string) =>
      (
        await db(app).asSystem(
          (tx) =>
            tx.execute<{ id: string }>(sql`
              INSERT INTO leads (organization_id, full_name, email, phone, service_id, source, status, consent_contact)
              VALUES (${org!.id}, ${fullName}, ${email}, '8888-2222', ${serviceId}, 'public_site', 'new', true) RETURNING id`),
          { orgId: org!.id },
        )
      ).rows[0]!.id;
    const week = [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({ dayOfWeek, startTime: '08:00', endTime: '17:00' }));
    expect((await nutri.put(`/appointments/availability/${nutriId}`, { windows: week, appointmentMinutes: 60 })).status).toBe(200);

    const today = new Date().toISOString().slice(0, 10);
    const to = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
    const ownerId = (await owner.get('/appointments/options')).body.ownMembershipId as string;
    expect((await nutri.get(`/appointments/slots?membershipId=${ownerId}&from=${today}&to=${to}`)).status).toBe(403);
    const slots = await assistant.get(`/appointments/slots?membershipId=${nutriId}&serviceId=${serviceId}&from=${today}&to=${to}`);
    expect(slots.status, JSON.stringify(slots.body)).toBe(200);
    expect(slots.body.durationMin).toBe(60);
    expect(slots.body.slots.length).toBeGreaterThan(0);
    const slot = slots.body.slots[2] as { startsAt: string; endsAt: string };

    const carlos = await newLead('Carlos Jiménez Rojas', 'carlos@prueba.test');
    const closed = await assistant.post(`/leads/${carlos}/convert`, {
      firstName: 'Carlos',
      lastName: 'Jiménez Rojas',
      phone: '8888-3333',
      appointment: { membershipId: nutriId, serviceId, startsAt: slot.startsAt, mode: 'in_person', notes: 'Traer exámenes' },
    });
    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    const clientId = closed.body.client.id as string;
    expect(closed.body.client).toMatchObject({ status: 'prospect', email: 'carlos@prueba.test', phone: '8888-3333', primaryMembershipId: nutriId, hasPortalAccess: false });
    expect(closed.body.appointment).toMatchObject({ clientId, membershipId: nutriId, status: 'confirmed', startsAt: slot.startsAt, endsAt: slot.endsAt });
    expect(closed.body.lead).toMatchObject({ status: 'converted', convertedClientId: clientId });
    // Ese espacio ya no se ofrece.
    const after = await assistant.get(`/appointments/slots?membershipId=${nutriId}&serviceId=${serviceId}&from=${today}&to=${to}`);
    expect(after.body.slots.map((s: { startsAt: string }) => s.startsAt)).not.toContain(slot.startsAt);
    // La cita cuenta en el arranque; el portal sigue pendiente hasta que se le dé acceso a mano.
    const steps = Object.fromEntries(((await nutri.get(`/clients/${clientId}/onboarding`)).body.steps as { key: string; state: string }[]).map((s) => [s.key, s.state]));
    expect(steps).toMatchObject({ appointment: 'done', portal: 'todo' });

    // Si la hora ya no está libre, no se crea nada.
    const sofia = await newLead('Sofía Vargas', 'sofia@prueba.test');
    const clash = await assistant.post(`/leads/${sofia}/convert`, {
      firstName: 'Sofía',
      lastName: 'Vargas',
      appointment: { membershipId: nutriId, startsAt: slot.startsAt },
    });
    expect(clash.status).toBe(409);
    expect((await assistant.get('/leads?status=new')).body.items.map((l: { id: string }) => l.id)).toContain(sofia);
    expect((await assistant.get('/clients?q=sofia&status=all')).body.items).toHaveLength(0);

    // La nutricionista solo agenda en su propia agenda.
    const own = await nutri.post(`/leads/${sofia}/convert`, { firstName: 'Sofía', lastName: 'Vargas', appointment: { membershipId: ownerId, startsAt: slot.startsAt } });
    expect(own.status).toBe(403);

    // Con la primera consulta pasa a activo.
    expect((await nutri.post(`/clients/${clientId}/consultations`, { consultationType: 'initial', occurredAt: new Date().toISOString(), reason: 'Primera consulta' })).status).toBe(201);
    expect((await nutri.get(`/clients/${clientId}`)).body.status).toBe('active');
  });

  it('despublicar oculta el sitio', async () => {
    expect((await owner.put('/site', { ...SITE, isPublished: false })).status).toBe(200);
    expect((await visitor.get('/public/site')).status).toBe(404);
  });
});
