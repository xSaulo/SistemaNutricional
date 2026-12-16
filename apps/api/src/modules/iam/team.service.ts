import { HttpStatus, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import {
  ALL_PERMISSIONS,
  ERROR_CODES,
  isPermission,
  MemberSummary,
  Permission,
  RoleInput,
  RoleSummary,
  Specialty,
  suggestSlug,
  UpdateMemberInput,
} from '@sn/shared';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { isUniqueViolation } from '../../common/http/db-errors';
import { DatabaseService } from '../../database/database.service';
import { memberships, rolePermissions, roles, specialties, users } from '../../database/schema';
import { IamService } from './iam.service';

/**
 * Equipo y roles, en la transacción de la petición (con RLS). El equipo de
 * una organización es chico (lo acota el plan), así que las listas no se paginan.
 */
@Injectable()
export class TeamService {
  constructor(
    private readonly db: DatabaseService,
    private readonly iam: IamService,
  ) {}

  async listMembers(orgId: string): Promise<MemberSummary[]> {
    const rows = await this.db
      .tx()
      .select({
        id: memberships.id,
        userId: memberships.userId,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        status: memberships.status,
        roleId: roles.id,
        roleKey: roles.key,
        roleName: roles.name,
        specialtyCode: memberships.specialtyCode,
        professionalTitle: memberships.professionalTitle,
        licenseNumber: memberships.licenseNumber,
        joinedAt: memberships.joinedAt,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .innerJoin(roles, and(eq(roles.organizationId, memberships.organizationId), eq(roles.id, memberships.roleId)))
      .where(eq(memberships.organizationId, orgId))
      .orderBy(asc(users.firstName), asc(users.lastName));
    return rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      email: r.email,
      firstName: r.firstName,
      lastName: r.lastName,
      status: r.status,
      role: { id: r.roleId, key: r.roleKey, name: r.roleName },
      specialtyCode: r.specialtyCode,
      professionalTitle: r.professionalTitle,
      licenseNumber: r.licenseNumber,
      joinedAt: r.joinedAt?.toISOString() ?? null,
    }));
  }

  /**
   * Cambia rol, estado o datos profesionales de un miembro. Reglas:
   * nadie se desactiva ni se cambia el rol a sí mismo; solo una persona dueña
   * toca a otra dueña o da el rol de dueña; siempre queda al menos una dueña activa.
   */
  async updateMember(actor: Actor, membershipId: string, input: UpdateMemberInput): Promise<MemberSummary> {
    const target = await this.iam.findMembership(actor.orgId, membershipId);
    if (!target) throw ApiError.notFound('No encontramos a esa persona en el equipo.');
    const isSelf = target.id === actor.membershipId;
    const changingRole = input.roleId !== undefined && input.roleId !== target.roleId;
    const changingStatus = input.status !== undefined;

    if (isSelf && (changingRole || input.status === 'disabled')) {
      throw ApiError.forbidden('No podés cambiar tu propio rol ni desactivarte. Pedíselo a otra persona dueña.');
    }
    if ((target.roleKey === 'owner' && (changingRole || changingStatus)) && actor.roleKey !== 'owner') {
      throw ApiError.forbidden('Solo una persona dueña puede cambiar a otra persona dueña.');
    }

    let newRole: { id: string; key: string } | null = null;
    if (changingRole) {
      newRole = await this.iam.findRole(actor.orgId, input.roleId!);
      if (!newRole) throw new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, 'Revisá los datos marcados.', { roleId: 'Ese rol no existe.' });
      if (newRole.key === 'owner' && actor.roleKey !== 'owner') throw ApiError.forbidden('Solo una persona dueña puede dar el rol de dueña.');
    }

    // Reactivar a alguien que nunca aceptó la invitación lo deja otra vez como invitado.
    let status = input.status as 'invited' | 'active' | 'disabled' | undefined;
    if (status === 'active' && !target.joinedAt) status = 'invited';
    if (status === target.status) status = undefined;

    const losesOwner = target.roleKey === 'owner' && target.status === 'active' && ((newRole && newRole.key !== 'owner') || status === 'disabled');
    if (losesOwner && (await this.iam.countActiveOwners(actor.orgId)) <= 1) {
      throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'La organización necesita al menos una persona dueña activa.');
    }

    await this.iam.updateMembership(actor.orgId, membershipId, {
      ...(newRole ? { roleId: newRole.id } : {}),
      ...(status ? { status } : {}),
      ...(input.specialtyCode !== undefined ? { specialtyCode: input.specialtyCode } : {}),
      ...(input.professionalTitle !== undefined ? { professionalTitle: input.professionalTitle } : {}),
      ...(input.licenseNumber !== undefined ? { licenseNumber: input.licenseNumber } : {}),
    });
    const updated = (await this.listMembers(actor.orgId)).find((m) => m.id === membershipId);
    return updated!;
  }

  async listRoles(orgId: string): Promise<RoleSummary[]> {
    const tx = this.db.tx();
    const roleRows = await tx
      .select({ id: roles.id, key: roles.key, name: roles.name, description: roles.description, isSystem: roles.isSystem })
      .from(roles)
      .where(eq(roles.organizationId, orgId))
      .orderBy(asc(roles.createdAt));
    const perms = await tx
      .select({ roleId: rolePermissions.roleId, permission: rolePermissions.permission })
      .from(rolePermissions)
      .where(eq(rolePermissions.organizationId, orgId));
    const counts = await tx
      .select({ roleId: memberships.roleId, n: sql<number>`count(*)::int` })
      .from(memberships)
      .where(and(eq(memberships.organizationId, orgId), inArray(memberships.status, ['invited', 'active'])))
      .groupBy(memberships.roleId);
    return roleRows.map((r) => ({
      ...r,
      permissions: perms
        .filter((p) => p.roleId === r.id)
        .map((p) => p.permission)
        .filter(isPermission)
        .sort((a, b) => ALL_PERMISSIONS.indexOf(a) - ALL_PERMISSIONS.indexOf(b)),
      memberCount: counts.find((c) => c.roleId === r.id)?.n ?? 0,
    }));
  }

  /** Nadie da permisos que no tiene (salvo la persona dueña, que los tiene todos). */
  private assertCanGrant(actor: Actor, permissions: readonly Permission[]): void {
    const missing = permissions.filter((p) => !actor.permissions.has(p));
    if (missing.length) throw ApiError.forbidden('No podés dar permisos que vos no tenés.');
  }

  private async setPermissions(orgId: string, roleId: string, permissions: readonly Permission[]): Promise<void> {
    const tx = this.db.tx();
    await tx.delete(rolePermissions).where(and(eq(rolePermissions.organizationId, orgId), eq(rolePermissions.roleId, roleId)));
    const unique = [...new Set(permissions)];
    if (unique.length) await tx.insert(rolePermissions).values(unique.map((permission) => ({ organizationId: orgId, roleId, permission })));
  }

  async createRole(actor: Actor, input: RoleInput): Promise<RoleSummary> {
    this.assertCanGrant(actor, input.permissions);
    const base = `custom_${suggestSlug(input.name).replace(/-/g, '_').slice(0, 40) || 'rol'}`;
    let id: string | undefined;
    for (let i = 0; i < 5 && !id; i += 1) {
      const key = i === 0 ? base : `${base}_${i + 1}`;
      try {
        const [row] = await this.db
          .tx()
          .transaction(async (sp) =>
            sp
              .insert(roles)
              .values({ organizationId: actor.orgId, key, name: input.name, description: input.description ?? null, isSystem: false })
              .returning({ id: roles.id }),
          );
        id = row!.id;
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
      }
    }
    if (!id) throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Ya hay un rol con ese nombre.');
    await this.setPermissions(actor.orgId, id, input.permissions);
    return (await this.listRoles(actor.orgId)).find((r) => r.id === id)!;
  }

  async updateRole(actor: Actor, roleId: string, input: RoleInput): Promise<RoleSummary> {
    const role = await this.iam.findRole(actor.orgId, roleId);
    if (!role) throw ApiError.notFound('No encontramos ese rol.');
    if (role.key === 'owner') throw ApiError.forbidden('El rol de dueña siempre tiene todos los permisos.');
    const current = (await this.listRoles(actor.orgId)).find((r) => r.id === roleId)!;
    // Solo hay que poder dar lo que se agrega; quitar se permite.
    this.assertCanGrant(actor, input.permissions.filter((p) => !current.permissions.includes(p)));
    if (actor.membershipId && (await this.isOwnRole(actor, roleId))) {
      throw ApiError.forbidden('No podés cambiar los permisos de tu propio rol.');
    }
    await this.db
      .tx()
      .update(roles)
      .set({ name: input.name, description: input.description ?? null })
      .where(and(eq(roles.organizationId, actor.orgId), eq(roles.id, roleId)));
    await this.setPermissions(actor.orgId, roleId, input.permissions);
    return (await this.listRoles(actor.orgId)).find((r) => r.id === roleId)!;
  }

  private async isOwnRole(actor: Actor, roleId: string): Promise<boolean> {
    const me = await this.iam.findMembership(actor.orgId, actor.membershipId!);
    return me?.roleId === roleId;
  }

  async deleteRole(actor: Actor, roleId: string): Promise<void> {
    const role = (await this.listRoles(actor.orgId)).find((r) => r.id === roleId);
    if (!role) throw ApiError.notFound('No encontramos ese rol.');
    if (role.isSystem) throw ApiError.forbidden('Los roles base no se borran; podés cambiar sus permisos.');
    const [anyMember] = await this.db
      .tx()
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.organizationId, actor.orgId), eq(memberships.roleId, roleId)))
      .limit(1);
    if (anyMember) throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, 'Ese rol tiene personas asignadas. Cambiales el rol primero.');
    await this.db.tx().delete(roles).where(and(eq(roles.organizationId, actor.orgId), eq(roles.id, roleId)));
  }

  async listSpecialties(): Promise<Specialty[]> {
    return this.db
      .tx()
      .select({ code: specialties.code, name: specialties.name })
      .from(specialties)
      .where(eq(specialties.isActive, true))
      .orderBy(asc(specialties.name));
  }
}
