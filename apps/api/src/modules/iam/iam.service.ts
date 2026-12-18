import { Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { BASE_ROLES, isPermission, Permission } from '@sn/shared';
import { DatabaseService } from '../../database/database.service';
import { memberships, rolePermissions, roles, users } from '../../database/schema';

export interface ActiveMembership {
  membershipId: string;
  roleKey: string;
  roleName: string;
  permissions: Permission[];
}

export interface MembershipRow {
  id: string;
  userId: string;
  status: 'invited' | 'active' | 'disabled';
  joinedAt: Date | null;
  roleId: string;
  roleKey: string;
  roleName: string;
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

  async findRole(orgId: string, roleId: string): Promise<{ id: string; key: string; name: string } | null> {
    const [row] = await this.db
      .tx()
      .select({ id: roles.id, key: roles.key, name: roles.name })
      .from(roles)
      .where(and(eq(roles.organizationId, orgId), eq(roles.id, roleId)))
      .limit(1);
    return row ?? null;
  }

  async findMembershipByUser(orgId: string, userId: string): Promise<{ id: string; status: 'invited' | 'active' | 'disabled' } | null> {
    const [row] = await this.db
      .tx()
      .select({ id: memberships.id, status: memberships.status })
      .from(memberships)
      .where(and(eq(memberships.organizationId, orgId), eq(memberships.userId, userId)))
      .limit(1);
    return row ?? null;
  }

  /** Nombres de miembros por id de membresía, en una sola consulta (sin N+1). */
  async namesByMembership(orgId: string, membershipIds: readonly string[]): Promise<Map<string, string>> {
    const ids = [...new Set(membershipIds)];
    if (ids.length === 0) return new Map();
    const rows = await this.db
      .tx()
      .select({ id: memberships.id, firstName: users.firstName, lastName: users.lastName })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.organizationId, orgId), inArray(memberships.id, ids)));
    return new Map(rows.map((r) => [r.id, `${r.firstName} ${r.lastName}`.trim()]));
  }

  /** Nombres de miembros de la organización por id de usuario (quién subió o registró algo). */
  async namesByUser(orgId: string, userIds: readonly (string | null)[]): Promise<Map<string, string>> {
    const ids = [...new Set(userIds.filter((v): v is string => !!v))];
    if (ids.length === 0) return new Map();
    const rows = await this.db
      .tx()
      .select({ id: users.id, firstName: users.firstName, lastName: users.lastName })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.organizationId, orgId), inArray(memberships.userId, ids)));
    return new Map(rows.map((r) => [r.id, `${r.firstName} ${r.lastName}`.trim()]));
  }

  /** Usuarios activos de la organización cuyo rol tiene un permiso (a quién avisar). */
  async userIdsWithPermission(orgId: string, permission: Permission): Promise<string[]> {
    const rows = await this.db
      .tx()
      .selectDistinct({ userId: memberships.userId })
      .from(memberships)
      .innerJoin(
        rolePermissions,
        and(eq(rolePermissions.organizationId, memberships.organizationId), eq(rolePermissions.roleId, memberships.roleId)),
      )
      .where(and(eq(memberships.organizationId, orgId), eq(memberships.status, 'active'), eq(rolePermissions.permission, permission)));
    return rows.map((r) => r.userId);
  }

  async findMembershipSpecialty(orgId: string, membershipId: string): Promise<string | null> {
    const [row] = await this.db
      .tx()
      .select({ specialtyCode: memberships.specialtyCode })
      .from(memberships)
      .where(and(eq(memberships.organizationId, orgId), eq(memberships.id, membershipId)))
      .limit(1);
    return row?.specialtyCode ?? null;
  }

  async findMembership(orgId: string, membershipId: string): Promise<MembershipRow | null> {
    const [row] = await this.db
      .tx()
      .select({
        id: memberships.id,
        userId: memberships.userId,
        status: memberships.status,
        joinedAt: memberships.joinedAt,
        roleId: roles.id,
        roleKey: roles.key,
        roleName: roles.name,
      })
      .from(memberships)
      .innerJoin(roles, and(eq(roles.organizationId, memberships.organizationId), eq(roles.id, memberships.roleId)))
      .where(and(eq(memberships.organizationId, orgId), eq(memberships.id, membershipId)))
      .limit(1);
    return row ?? null;
  }

  async updateMembership(
    orgId: string,
    membershipId: string,
    changes: Partial<{
      roleId: string;
      status: 'invited' | 'active' | 'disabled';
      specialtyCode: string | null;
      professionalTitle: string | null;
      licenseNumber: string | null;
    }>,
  ): Promise<void> {
    const set: Record<string, unknown> = { ...changes };
    if (changes.status === 'disabled') set.disabledAt = sql`now()`;
    if (changes.status && changes.status !== 'disabled') set.disabledAt = null;
    await this.db
      .tx()
      .update(memberships)
      .set(set)
      .where(and(eq(memberships.organizationId, orgId), eq(memberships.id, membershipId)));
  }

  /** Activa una membresía invitada de esa persona. Devuelve false si ya no está pendiente. */
  async activateInvitedMembership(orgId: string, membershipId: string, userId: string): Promise<boolean> {
    const rows = await this.db
      .tx()
      .update(memberships)
      .set({ status: 'active', joinedAt: sql`now()` })
      .where(
        and(
          eq(memberships.organizationId, orgId),
          eq(memberships.id, membershipId),
          eq(memberships.userId, userId),
          eq(memberships.status, 'invited'),
        ),
      )
      .returning({ id: memberships.id });
    return rows.length > 0;
  }

  /** Cuántas personas dueñas activas tiene la organización (pocas filas: el equipo es chico). */
  async countActiveOwners(orgId: string): Promise<number> {
    const rows = await this.db
      .tx()
      .select({ id: memberships.id })
      .from(memberships)
      .innerJoin(roles, and(eq(roles.organizationId, memberships.organizationId), eq(roles.id, memberships.roleId)))
      .where(and(eq(memberships.organizationId, orgId), eq(memberships.status, 'active'), eq(roles.key, 'owner')));
    return rows.length;
  }

  /** Personas activas del equipo sin segundo factor (el equipo es chico: pocas filas). */
  async countMembersWithoutMfa(orgId: string): Promise<number> {
    const rows = await this.db
      .tx()
      .select({ id: memberships.id })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.organizationId, orgId), eq(memberships.status, 'active'), eq(users.mfaEnabled, false)));
    return rows.length;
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
