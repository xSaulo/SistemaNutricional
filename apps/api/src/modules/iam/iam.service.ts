import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { BASE_ROLES, isPermission, Permission } from '@sn/shared';
import { DatabaseService } from '../../database/database.service';
import { memberships, rolePermissions, roles } from '../../database/schema';

export interface ActiveMembership {
  membershipId: string;
  roleKey: string;
  roleName: string;
  permissions: Permission[];
}

/** Equipo de la organización: roles, permisos y miembros. */
@Injectable()
export class IamService {
  constructor(private readonly db: DatabaseService) {}

  /** Copia los roles base (dueño, nutricionista, entrenador, asistente) a una organización nueva. */
  async createBaseRoles(orgId: string): Promise<Map<string, string>> {
    const tx = this.db.tx();
    const ids = new Map<string, string>();
    for (const role of BASE_ROLES) {
      const [row] = await tx
        .insert(roles)
        .values({ organizationId: orgId, key: role.key, name: role.name, description: role.description, isSystem: true })
        .returning({ id: roles.id });
      ids.set(role.key, row!.id);
      if (role.permissions.length) {
        await tx
          .insert(rolePermissions)
          .values(role.permissions.map((permission) => ({ organizationId: orgId, roleId: row!.id, permission })));
      }
    }
    return ids;
  }

  async addMember(input: {
    orgId: string;
    userId: string;
    roleKey: string;
    status?: 'invited' | 'active';
    specialtyCode?: string | null;
    professionalTitle?: string | null;
    invitedBy?: string | null;
  }): Promise<string> {
    const tx = this.db.tx();
    const [role] = await tx
      .select({ id: roles.id })
      .from(roles)
      .where(and(eq(roles.organizationId, input.orgId), eq(roles.key, input.roleKey)))
      .limit(1);
    if (!role) throw new Error(`El rol ${input.roleKey} no existe en la organización.`);
    const status = input.status ?? 'invited';
    const [row] = await tx
      .insert(memberships)
      .values({
        organizationId: input.orgId,
        userId: input.userId,
        roleId: role.id,
        status,
        specialtyCode: input.specialtyCode ?? null,
        professionalTitle: input.professionalTitle ?? null,
        invitedBy: input.invitedBy ?? null,
        joinedAt: status === 'active' ? sql`now()` : null,
      })
      .returning({ id: memberships.id });
    return row!.id;
  }

  /** Membresía activa de la persona en la organización, con su rol y permisos. Una sola consulta. */
  async findActiveMembership(userId: string, orgId: string): Promise<ActiveMembership | null> {
    const rows = await this.db
      .tx()
      .select({
        membershipId: memberships.id,
        roleKey: roles.key,
        roleName: roles.name,
        permission: rolePermissions.permission,
      })
      .from(memberships)
      .innerJoin(roles, and(eq(roles.organizationId, memberships.organizationId), eq(roles.id, memberships.roleId)))
      .leftJoin(
        rolePermissions,
        and(eq(rolePermissions.organizationId, roles.organizationId), eq(rolePermissions.roleId, roles.id)),
      )
      .where(and(eq(memberships.organizationId, orgId), eq(memberships.userId, userId), eq(memberships.status, 'active')));
    const first = rows[0];
    if (!first) return null;
    const permissions = rows.map((r) => r.permission).filter((p): p is Permission => !!p && isPermission(p));
    return { membershipId: first.membershipId, roleKey: first.roleKey, roleName: first.roleName, permissions };
  }
}
