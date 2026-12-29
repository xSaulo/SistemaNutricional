import type { INestApplicationContext } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DatabaseService } from '../database.service';
import { clientCareTeam, clients, organizations } from '../schema';
import { IamService } from '../../modules/iam/iam.service';
import { OrganizationsService } from '../../modules/platform/organizations.service';
import { PasswordService } from '../../modules/auth/password.service';
import { UsersService } from '../../modules/auth/users.service';

export interface PersonInput {
  email: string;
  firstName: string;
  lastName: string;
  password: string;
}

/**
 * Crea (o reutiliza) una organización activa con su dueño, un profesional
 * opcional y un cliente con acceso al portal. Lo usan los datos de demostración
 * y las pruebas, con contraseñas ya puestas. Las clínicas reales las monta el
 * proveedor con `ProvisioningService` (D140); no hay registro público (D142).
 */
export async function provisionOrganization(
  app: INestApplicationContext,
  input: {
    slug: string;
    name: string;
    owner: PersonInput;
    nutritionist?: PersonInput;
    /** Entrenador; si hay cliente, queda en su equipo de atención como apoyo. */
    trainer?: PersonInput;
    client?: PersonInput;
    /** El profesional atiende al cliente (queda en su equipo de atención). */
    nutritionistAttendsClient?: boolean;
  },
): Promise<{ orgId: string; ownerId: string; nutritionistId: string | null; clientUserId: string | null; clientId: string | null }> {
  const db = app.get(DatabaseService);
  const orgs = app.get(OrganizationsService);
  const iam = app.get(IamService);
  const users = app.get(UsersService);
  const passwords = app.get(PasswordService);

  const ensureUser = async (p: PersonInput): Promise<string> => {
    const existing = await users.findIdByEmail(p.email);
    if (existing) return existing;
    const id = await users.create({ email: p.email, firstName: p.firstName, lastName: p.lastName });
    await users.setPassword(id, await passwords.hash(p.password));
    return id;
  };

  return db.asSystem(async (tx) => {
    const [found] = await tx.select({ id: organizations.id }).from(organizations).where(eq(organizations.slug, input.slug)).limit(1);
    const ownerId = await ensureUser(input.owner);
    let orgId = found?.id;
    if (!orgId) {
      orgId = (await orgs.createOrganization({ slug: input.slug, name: input.name })).id;
      await iam.createBaseRoles(orgId);
      await iam.addMember({ orgId, userId: ownerId, roleKey: 'owner', status: 'active' });
    }

    let nutritionistId: string | null = null;
    if (input.nutritionist) {
      nutritionistId = await ensureUser(input.nutritionist);
      if (!(await iam.findActiveMembership(nutritionistId, orgId))) {
        await iam.addMember({ orgId, userId: nutritionistId, roleKey: 'nutritionist', status: 'active', specialtyCode: 'nutrition' });
      }
    }

    let clientUserId: string | null = null;
    let clientId: string | null = null;
    if (input.client) {
      clientUserId = await ensureUser(input.client);
      const [existing] = await tx
        .select({ id: clients.id })
        .from(clients)
        .where(and(eq(clients.organizationId, orgId), eq(clients.userId, clientUserId)))
        .limit(1);
      clientId = existing?.id ?? null;
      if (!clientId) {
        const [row] = await tx
          .insert(clients)
          .values({
            organizationId: orgId,
            userId: clientUserId,
            code: `DEMO-${Date.now().toString(36).toUpperCase()}`,
            firstName: input.client.firstName,
            lastName: input.client.lastName,
            email: input.client.email,
          })
          .returning({ id: clients.id });
        clientId = row!.id;
      }
    }
    if (input.nutritionistAttendsClient && nutritionistId && clientId) {
      const membership = await iam.findActiveMembership(nutritionistId, orgId);
      if (membership) {
        await tx
          .insert(clientCareTeam)
          .values({ organizationId: orgId, clientId, membershipId: membership.membershipId, role: 'primary', specialtyCode: 'nutrition' })
          .onConflictDoNothing();
      }
    }
    if (input.trainer) {
      const trainerId = await ensureUser(input.trainer);
      let membershipId = (await iam.findActiveMembership(trainerId, orgId))?.membershipId;
      if (!membershipId) {
        await iam.addMember({ orgId, userId: trainerId, roleKey: 'trainer', status: 'active', specialtyCode: 'training' });
        membershipId = (await iam.findActiveMembership(trainerId, orgId))?.membershipId;
      }
      if (clientId && membershipId) {
        await tx.insert(clientCareTeam).values({ organizationId: orgId, clientId, membershipId, role: 'support', specialtyCode: 'training' }).onConflictDoNothing();
      }
    }
    return { orgId, ownerId, nutritionistId, clientUserId, clientId };
  });
}
