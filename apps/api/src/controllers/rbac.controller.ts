import type { RequestHandler } from "express";
import { Prisma, prisma } from "@repo/database";
import { cache } from "../services/cache.service";
import { ensureAuthUser, requireFirmMember, requireFirmOwner } from "../services/firmAccess.service";
import { BadRequestError, ConflictError, NotFoundError } from "../utils/apiError";

const CACHE_TTL_SECONDS = 60;

const roleSelect = {
  id: true,
  firmId: true,
  name: true,
  description: true,
  isSystem: true,
  isActive: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
};

const permissionSelect = {
  id: true,
  firmId: true,
  resource: true,
  action: true,
  description: true,
  isActive: true,
  deletedAt: true,
  createdAt: true,
};

const rbacCachePrefix = (firmId: string) => `firm:${firmId}:rbac:`;

const invalidateRbacCache = async (firmId: string) => {
  await cache.delByPrefix(rbacCachePrefix(firmId));
  await cache.delByPrefix(`firm:${firmId}:members:`);
  await cache.delByPrefix(`firm:${firmId}:member:`);
};

const getPagination = (req: Parameters<RequestHandler>[0]) => {
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 20);
  return { page, limit, skip: (page - 1) * limit };
};

const paginationMeta = (page: number, limit: number, total: number) => ({
  page,
  limit,
  total,
  pages: Math.ceil(total / limit),
});

const mapPrismaError = (error: unknown, conflictMessage: string): never => {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      throw new ConflictError(conflictMessage);
    }

    if (error.code === "P2025") {
      throw new NotFoundError("Resource not found");
    }
  }

  throw error;
};

const ensureMemberInFirm = async (firmId: string, memberId: string) => {
  const member = await prisma.firmMember.findFirst({
    where: { id: memberId, firmId },
    select: {
      id: true,
      userId: true,
      status: true,
      firm: {
        select: {
          createdById: true,
        },
      },
    },
  });

  if (!member) {
    throw new NotFoundError("Firm member not found");
  }

  return member;
};

const ensureActiveMemberInFirm = async (firmId: string, memberId: string) => {
  const member = await ensureMemberInFirm(firmId, memberId);

  if (member.status !== "ACTIVE") {
    throw new BadRequestError("Cannot modify RBAC for an inactive firm member");
  }

  return member;
};

const assertNotOwnerMember = (member: Awaited<ReturnType<typeof ensureMemberInFirm>>) => {
  if (member.userId === member.firm.createdById) {
    throw new BadRequestError("Owner RBAC assignments cannot be modified");
  }
};

const ensureRoleInFirm = async (firmId: string, roleId: string) => {
  const role = await prisma.role.findFirst({
    where: { id: roleId, firmId, isActive: true, deletedAt: null },
    select: { id: true, isSystem: true, name: true },
  });

  if (!role) {
    throw new NotFoundError("Role not found");
  }

  return role;
};

const ensurePermissionInFirm = async (firmId: string, permissionId: string) => {
  const permission = await prisma.permission.findFirst({
    where: { id: permissionId, firmId, isActive: true, deletedAt: null },
    select: { id: true },
  });

  if (!permission) {
    throw new NotFoundError("Permission not found");
  }

  return permission;
};

const ensurePermissionsInFirm = async (firmId: string, permissionIds: string[]) => {
  const uniqueIds = Array.from(new Set(permissionIds));
  const permissions = await prisma.permission.findMany({
    where: { id: { in: uniqueIds }, firmId, isActive: true, deletedAt: null },
    select: { id: true },
  });

  if (permissions.length !== uniqueIds.length) {
    throw new BadRequestError("One or more permissions do not belong to this firm");
  }

  return uniqueIds;
};

const ensureRolesInFirm = async (firmId: string, roleIds: string[]) => {
  const uniqueIds = Array.from(new Set(roleIds));
  const roles = await prisma.role.findMany({
    where: { id: { in: uniqueIds }, firmId, isActive: true, deletedAt: null },
    select: { id: true, isSystem: true },
  });

  if (roles.length !== uniqueIds.length) {
    throw new BadRequestError("One or more roles do not belong to this firm");
  }

  return uniqueIds;
};

const assertMutableRolePermissions = (role: Awaited<ReturnType<typeof ensureRoleInFirm>>) => {
  if (role.isSystem) {
    throw new BadRequestError("System role permissions cannot be modified");
  }
};

export const createRole: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);

  try {
    const role = await prisma.role.create({
      data: {
        firmId: req.params.firmId,
        name: req.body.name,
        description: req.body.description,
      },
      select: roleSelect,
    });

    await invalidateRbacCache(req.params.firmId);

    res.status(201).json({ success: true, data: { role } });
  } catch (error) {
    mapPrismaError(error, "Role already exists for this firm");
  }
};

export const listRoles: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const cacheKey = `${rbacCachePrefix(req.params.firmId)}roles:list:page:${page}:limit:${limit}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const where = { firmId: req.params.firmId, isActive: true, deletedAt: null };
  const [roles, total] = await prisma.$transaction([
    prisma.role.findMany({
      where,
      select: roleSelect,
      orderBy: { name: "asc" },
      skip,
      take: limit,
    }),
    prisma.role.count({ where }),
  ]);
  const data = { roles };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const getRole: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const cacheKey = `${rbacCachePrefix(req.params.firmId)}roles:${req.params.roleId}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const role = await prisma.role.findFirst({
    where: { id: req.params.roleId, firmId: req.params.firmId, isActive: true, deletedAt: null },
    select: {
      ...roleSelect,
      permissions: {
        select: {
          permission: { select: permissionSelect },
        },
      },
    },
  });

  if (!role) {
    throw new NotFoundError("Role not found");
  }

  const data = { role };
  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  res.json({ success: true, data });
};

export const updateRole: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existingRole = await ensureRoleInFirm(req.params.firmId, req.params.roleId);

  if (existingRole.isSystem) {
    throw new BadRequestError("System roles cannot be modified");
  }

  try {
    const role = await prisma.role.update({
      where: { id: existingRole.id },
      data: {
        ...(req.body.name !== undefined ? { name: req.body.name } : {}),
        ...(req.body.description !== undefined ? { description: req.body.description } : {}),
      },
      select: roleSelect,
    });

    await invalidateRbacCache(req.params.firmId);

    res.json({ success: true, data: { role } });
  } catch (error) {
    mapPrismaError(error, "Role already exists for this firm");
  }
};

export const deleteRole: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const role = await ensureRoleInFirm(req.params.firmId, req.params.roleId);

  if (role.isSystem) {
    throw new BadRequestError("System roles cannot be deleted");
  }

  const [memberAssignments, permissionAssignments] = await prisma.$transaction([
    prisma.memberRole.count({ where: { roleId: role.id } }),
    prisma.rolePermission.count({ where: { roleId: role.id } }),
  ]);

  if (memberAssignments > 0 || permissionAssignments > 0) {
    throw new BadRequestError("Role cannot be archived while assigned to members or permissions");
  }

  await prisma.role.update({
    where: { id: role.id },
    data: { isActive: false, deletedAt: new Date() },
  });
  await invalidateRbacCache(req.params.firmId);

  res.json({ success: true, message: "Role archived" });
};

export const createPermission: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);

  try {
    const permission = await prisma.permission.create({
      data: {
        firmId: req.params.firmId,
        resource: req.body.resource,
        action: req.body.action,
        description: req.body.description,
      },
      select: permissionSelect,
    });

    await invalidateRbacCache(req.params.firmId);

    res.status(201).json({ success: true, data: { permission } });
  } catch (error) {
    mapPrismaError(error, "Permission already exists for this resource/action");
  }
};

export const listPermissions: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);

  const { page, limit, skip } = getPagination(req);
  const cacheKey = `${rbacCachePrefix(req.params.firmId)}permissions:list:page:${page}:limit:${limit}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return res.json({ success: true, data: cached, meta: { cached: true } });
  }

  const where = { firmId: req.params.firmId, isActive: true, deletedAt: null };
  const [permissions, total] = await prisma.$transaction([
    prisma.permission.findMany({
      where,
      select: permissionSelect,
      orderBy: [{ resource: "asc" }, { action: "asc" }],
      skip,
      take: limit,
    }),
    prisma.permission.count({ where }),
  ]);
  const data = { permissions };
  const meta = paginationMeta(page, limit, total);

  await cache.setJson(cacheKey, { data, meta }, CACHE_TTL_SECONDS);

  res.json({ success: true, data, meta });
};

export const updatePermission: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const existingPermission = await ensurePermissionInFirm(
    req.params.firmId,
    req.params.permissionId
  );

  try {
    const permission = await prisma.permission.update({
      where: { id: existingPermission.id },
      data: {
        ...(req.body.resource !== undefined ? { resource: req.body.resource } : {}),
        ...(req.body.action !== undefined ? { action: req.body.action } : {}),
        ...(req.body.description !== undefined ? { description: req.body.description } : {}),
      },
      select: permissionSelect,
    });

    await invalidateRbacCache(req.params.firmId);

    res.json({ success: true, data: { permission } });
  } catch (error) {
    mapPrismaError(error, "Permission already exists for this resource/action");
  }
};

export const deletePermission: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const permission = await ensurePermissionInFirm(req.params.firmId, req.params.permissionId);

  const [roleAssignments, memberAssignments] = await prisma.$transaction([
    prisma.rolePermission.count({ where: { permissionId: permission.id } }),
    prisma.memberPermission.count({ where: { permissionId: permission.id } }),
  ]);

  if (roleAssignments > 0 || memberAssignments > 0) {
    throw new BadRequestError("Permission cannot be archived while assigned to roles or members");
  }

  await prisma.permission.update({
    where: { id: permission.id },
    data: { isActive: false, deletedAt: new Date() },
  });
  await invalidateRbacCache(req.params.firmId);

  res.json({ success: true, message: "Permission archived" });
};

export const addRolePermission: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const role = await ensureRoleInFirm(req.params.firmId, req.params.roleId);
  assertMutableRolePermissions(role);
  await ensurePermissionInFirm(req.params.firmId, req.params.permissionId);

  await prisma.rolePermission.upsert({
    where: {
      roleId_permissionId: {
        roleId: req.params.roleId,
        permissionId: req.params.permissionId,
      },
    },
    update: {},
    create: {
      roleId: req.params.roleId,
      permissionId: req.params.permissionId,
    },
  });

  await invalidateRbacCache(req.params.firmId);

  res.status(201).json({ success: true, message: "Permission assigned to role" });
};

export const removeRolePermission: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const role = await ensureRoleInFirm(req.params.firmId, req.params.roleId);
  assertMutableRolePermissions(role);
  await ensurePermissionInFirm(req.params.firmId, req.params.permissionId);

  await prisma.rolePermission.deleteMany({
    where: {
      roleId: req.params.roleId,
      permissionId: req.params.permissionId,
    },
  });

  await invalidateRbacCache(req.params.firmId);

  res.json({ success: true, message: "Permission removed from role" });
};

export const setRolePermissions: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const role = await ensureRoleInFirm(req.params.firmId, req.params.roleId);
  assertMutableRolePermissions(role);
  const permissionIds = await ensurePermissionsInFirm(req.params.firmId, req.body.permissionIds);

  await prisma.$transaction([
    prisma.rolePermission.deleteMany({ where: { roleId: req.params.roleId } }),
    ...permissionIds.map((permissionId) =>
      prisma.rolePermission.create({
        data: {
          roleId: req.params.roleId,
          permissionId,
        },
      })
    ),
  ]);

  await invalidateRbacCache(req.params.firmId);

  res.json({ success: true, message: "Role permissions replaced" });
};

export const addMemberRole: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const member = await ensureActiveMemberInFirm(req.params.firmId, req.params.memberId);
  assertNotOwnerMember(member);
  await ensureRoleInFirm(req.params.firmId, req.params.roleId);

  await prisma.memberRole.upsert({
    where: {
      memberId_roleId: {
        memberId: req.params.memberId,
        roleId: req.params.roleId,
      },
    },
    update: {},
    create: {
      memberId: req.params.memberId,
      roleId: req.params.roleId,
    },
  });

  await invalidateRbacCache(req.params.firmId);

  res.status(201).json({ success: true, message: "Role assigned to member" });
};

export const removeMemberRole: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const member = await ensureActiveMemberInFirm(req.params.firmId, req.params.memberId);
  assertNotOwnerMember(member);
  await ensureRoleInFirm(req.params.firmId, req.params.roleId);

  await prisma.memberRole.deleteMany({
    where: {
      memberId: req.params.memberId,
      roleId: req.params.roleId,
    },
  });

  await invalidateRbacCache(req.params.firmId);

  res.json({ success: true, message: "Role removed from member" });
};

export const setMemberRoles: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const member = await ensureActiveMemberInFirm(req.params.firmId, req.params.memberId);
  assertNotOwnerMember(member);
  const roleIds = await ensureRolesInFirm(req.params.firmId, req.body.roleIds);

  await prisma.$transaction([
    prisma.memberRole.deleteMany({ where: { memberId: req.params.memberId } }),
    ...roleIds.map((roleId) =>
      prisma.memberRole.create({
        data: {
          memberId: req.params.memberId,
          roleId,
        },
      })
    ),
  ]);

  await invalidateRbacCache(req.params.firmId);

  res.json({ success: true, message: "Member roles replaced" });
};

export const addMemberPermission: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const member = await ensureActiveMemberInFirm(req.params.firmId, req.params.memberId);
  assertNotOwnerMember(member);
  await ensurePermissionInFirm(req.params.firmId, req.body.permissionId);

  await prisma.memberPermission.upsert({
    where: {
      memberId_permissionId: {
        memberId: req.params.memberId,
        permissionId: req.body.permissionId,
      },
    },
    update: { granted: req.body.granted },
    create: {
      memberId: req.params.memberId,
      permissionId: req.body.permissionId,
      granted: req.body.granted,
    },
  });

  await invalidateRbacCache(req.params.firmId);

  res.status(201).json({ success: true, message: "Permission assigned to member" });
};

export const removeMemberPermission: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const member = await ensureActiveMemberInFirm(req.params.firmId, req.params.memberId);
  assertNotOwnerMember(member);
  await ensurePermissionInFirm(req.params.firmId, req.params.permissionId);

  await prisma.memberPermission.deleteMany({
    where: {
      memberId: req.params.memberId,
      permissionId: req.params.permissionId,
    },
  });

  await invalidateRbacCache(req.params.firmId);

  res.json({ success: true, message: "Permission removed from member" });
};

export const setMemberPermissions: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmOwner(req.params.firmId, user.id);
  const member = await ensureActiveMemberInFirm(req.params.firmId, req.params.memberId);
  assertNotOwnerMember(member);
  const permissionIds = await ensurePermissionsInFirm(
    req.params.firmId,
    req.body.permissions.map((permission: { permissionId: string }) => permission.permissionId)
  );
  const permissions = req.body.permissions.filter((permission: { permissionId: string }) =>
    permissionIds.includes(permission.permissionId)
  );

  await prisma.$transaction([
    prisma.memberPermission.deleteMany({ where: { memberId: req.params.memberId } }),
    ...permissions.map((permission: { permissionId: string; granted: boolean }) =>
      prisma.memberPermission.create({
        data: {
          memberId: req.params.memberId,
          permissionId: permission.permissionId,
          granted: permission.granted,
        },
      })
    ),
  ]);

  await invalidateRbacCache(req.params.firmId);

  res.json({ success: true, message: "Member permissions replaced" });
};

const getEffectivePermissionsForMember = async (firmId: string, memberId: string) => {
  const cacheKey = `${rbacCachePrefix(firmId)}effective:${memberId}`;
  const cached = await cache.getJson(cacheKey);

  if (cached) {
    return { data: cached, cached: true };
  }

  const [rolePermissions, directPermissions] = await prisma.$transaction([
    prisma.rolePermission.findMany({
      where: {
        role: {
          firmId,
          isActive: true,
          deletedAt: null,
          members: { some: { memberId } },
        },
        permission: { isActive: true, deletedAt: null },
      },
      select: {
        permission: {
          select: {
            id: true,
            resource: true,
            action: true,
          },
        },
      },
    }),
    prisma.memberPermission.findMany({
      where: {
        memberId,
        permission: { firmId, isActive: true, deletedAt: null },
      },
      select: {
        granted: true,
        permission: {
          select: {
            id: true,
            resource: true,
            action: true,
          },
        },
      },
    }),
  ]);

  const denied = new Set(
    directPermissions
      .filter((permission) => !permission.granted)
      .map((permission) => `${permission.permission.resource}:${permission.permission.action}`)
  );
  const granted = new Map<string, { id: string; resource: string; action: string }>();

  for (const rolePermission of rolePermissions) {
    const key = `${rolePermission.permission.resource}:${rolePermission.permission.action}`;
    granted.set(key, rolePermission.permission);
  }

  for (const directPermission of directPermissions) {
    const key = `${directPermission.permission.resource}:${directPermission.permission.action}`;

    if (directPermission.granted) {
      granted.set(key, directPermission.permission);
    }
  }

  const permissions = Array.from(granted.entries())
    .filter(([key]) => !denied.has(key))
    .map(([, permission]) => permission);
  const data = { permissions };

  await cache.setJson(cacheKey, data, CACHE_TTL_SECONDS);

  return { data, cached: false };
};

export const getMyPermissions: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  const member = await requireFirmMember(req.params.firmId, user.id);
  const result = await getEffectivePermissionsForMember(req.params.firmId, member.id);

  res.json({
    success: true,
    data: result.data,
    ...(result.cached ? { meta: { cached: true } } : {}),
  });
};

export const getMemberRoles: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensureMemberInFirm(req.params.firmId, req.params.memberId);

  const roles = await prisma.memberRole.findMany({
    where: {
      memberId: req.params.memberId,
      role: { firmId: req.params.firmId, isActive: true, deletedAt: null },
    },
    select: { role: { select: roleSelect } },
    orderBy: { createdAt: "asc" },
  });

  res.json({ success: true, data: { roles: roles.map((role) => role.role) } });
};

export const getMemberPermissions: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensureMemberInFirm(req.params.firmId, req.params.memberId);

  const permissions = await prisma.memberPermission.findMany({
    where: {
      memberId: req.params.memberId,
      permission: { firmId: req.params.firmId, isActive: true, deletedAt: null },
    },
    select: {
      granted: true,
      permission: { select: permissionSelect },
    },
    orderBy: { createdAt: "asc" },
  });

  res.json({ success: true, data: { permissions } });
};

export const getMemberEffectivePermissions: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensureMemberInFirm(req.params.firmId, req.params.memberId);
  const result = await getEffectivePermissionsForMember(req.params.firmId, req.params.memberId);

  res.json({
    success: true,
    data: result.data,
    ...(result.cached ? { meta: { cached: true } } : {}),
  });
};

export const getRoleMembers: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensureRoleInFirm(req.params.firmId, req.params.roleId);

  const members = await prisma.memberRole.findMany({
    where: { roleId: req.params.roleId, member: { firmId: req.params.firmId } },
    select: {
      member: {
        select: {
          id: true,
          firmId: true,
          userId: true,
          title: true,
          status: true,
          user: { select: { id: true, name: true, email: true } },
        },
      },
    },
  });

  res.json({ success: true, data: { members: members.map((member) => member.member) } });
};

export const getPermissionRoles: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensurePermissionInFirm(req.params.firmId, req.params.permissionId);

  const roles = await prisma.rolePermission.findMany({
    where: {
      permissionId: req.params.permissionId,
      role: { firmId: req.params.firmId, isActive: true, deletedAt: null },
    },
    select: { role: { select: roleSelect } },
  });

  res.json({ success: true, data: { roles: roles.map((role) => role.role) } });
};

export const getPermissionMembers: RequestHandler = async (req, res) => {
  const user = ensureAuthUser(req);
  await requireFirmMember(req.params.firmId, user.id);
  await ensurePermissionInFirm(req.params.firmId, req.params.permissionId);

  const members = await prisma.memberPermission.findMany({
    where: {
      permissionId: req.params.permissionId,
      member: { firmId: req.params.firmId },
    },
    select: {
      granted: true,
      member: {
        select: {
          id: true,
          firmId: true,
          userId: true,
          title: true,
          status: true,
          user: { select: { id: true, name: true, email: true } },
        },
      },
    },
  });

  res.json({ success: true, data: { members } });
};
