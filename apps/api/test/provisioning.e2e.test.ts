import type { INestApplication } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, organizations, subscriptions } from '../src/database/schema';
import { ProvisioningService } from '../src/modules/auth/provisioning.service';
import { browser, createTestApp, db, lastMailTo, outbox, tokenFromMail, uniq } from './app';
import { PASSWORD } from './helpers';

describe('Herramienta del proveedor (D140)', () => {
  let app: INestApplication;
  let provider: ProvisioningService;

  beforeAll(async () => {
    app = await createTestApp();
    provider = app.get(ProvisioningService);
  });
  afterAll(async () => {
    await app.close();
  });

  it('monta una clínica activa, sin plan, e invita a la dueña, que acepta y entra', async () => {
    const slug = uniq('prov');
    const email = `${slug}-duena@prueba.test`;
    const res = await provider.createOrganization({ slug, name: `Clínica ${slug}`, owner: { email, firstName: 'Ana', lastName: 'Duarte' } });
    expect(res.created).toBe(true);

    const [org] = await db(app).asSystem((tx) => tx.select().from(organizations).where(eq(organizations.id, res.orgId)));
    expect(org).toMatchObject({ status: 'active', trialEndsAt: null });
    const subs = await db(app).asSystem((tx) => tx.select().from(subscriptions).where(eq(subscriptions.organizationId, res.orgId)));
    expect(subs).toHaveLength(0);
    const audit = await db(app).asSystem((tx) =>
      tx.select().from(auditLog).where(and(eq(auditLog.organizationId, res.orgId), eq(auditLog.entityType, 'organization'))),
    );
    expect(audit[0]).toMatchObject({ actorType: 'platform', action: 'insert' });

    const mail = lastMailTo(app, email);
    expect(mail.subject).toBe(`Clínica ${slug} ya tiene su espacio`);
    expect(mail.text).toContain(`${slug}.localhost`);
    expect(mail.text).toContain('/aceptar-invitacion?token=');

    const b = browser(app, slug);
    const acc = await b.post('/auth/accept-invitation', { token: tokenFromMail(mail.text), password: PASSWORD });
    expect(acc.status, JSON.stringify(acc.body)).toBe(200);
    const me = await b.get('/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.membership.roleKey).toBe('owner');
  });

  it('volver a crear con los mismos datos reenvía la invitación; otra clínica en esa dirección se rechaza', async () => {
    const slug = uniq('prov');
    const email = `${slug}-duena@prueba.test`;
    const input = { slug, name: `Clínica ${slug}`, owner: { email, firstName: 'Ana', lastName: 'Duarte' } };
    await provider.createOrganization(input);
    const before = outbox(app).filter((m) => m.to === email).length;
    const again = await provider.createOrganization(input);
    expect(again.created).toBe(false);
    expect(outbox(app).filter((m) => m.to === email).length).toBe(before + 1);

    await expect(provider.createOrganization({ ...input, name: 'Otra clínica' })).rejects.toThrow('ya es de');
    await expect(provider.createOrganization({ ...input, slug: 'admin' })).rejects.toThrow();
  });

  it('suspende y reactiva: suspendida nadie entra y nada se borra', async () => {
    const slug = uniq('prov');
    const email = `${slug}-duena@prueba.test`;
    await provider.createOrganization({ slug, name: `Clínica ${slug}`, owner: { email, firstName: 'Ana', lastName: 'Duarte' } });
    const b = browser(app, slug);
    expect((await b.post('/auth/accept-invitation', { token: tokenFromMail(lastMailTo(app, email).text), password: PASSWORD })).status).toBe(200);

    await provider.setSuspended(slug, true, 'Pidió pausar el servicio');
    const me = await b.get('/auth/me');
    expect(me.status).toBe(403);
    expect(me.body.error.code).toBe('organization_suspended');
    const login = await browser(app, slug).post('/auth/login', { email, password: PASSWORD });
    expect(login.status).toBe(403);

    const listed = (await provider.list()).find((o) => o.slug === slug);
    expect(listed).toMatchObject({ status: 'suspended', suspensionReason: 'Pidió pausar el servicio' });

    await provider.setSuspended(slug, false);
    const back = await browser(app, slug).post('/auth/login', { email, password: PASSWORD });
    expect(back.status).toBe(200);
    expect((await provider.list()).find((o) => o.slug === slug)).toMatchObject({ status: 'active', suspensionReason: null });

    await expect(provider.setSuspended('no-existe-xyz', true)).rejects.toThrow('No hay ninguna organización');
  });
});
