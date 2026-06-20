import { Router } from "express";
import {
  addMemberPermission,
  addMemberRole,
  addRolePermission,
  createPermission,
  createRole,
  deletePermission,
  deleteRole,
  getMemberEffectivePermissions,
  getMemberPermissions,
  getMemberRoles,
  getMyPermissions,
  getPermissionMembers,
  getPermissionRoles,
  getRole,
  getRoleMembers,
  listPermissions,
  listRoles,
  removeMemberPermission,
  removeMemberRole,
  removeRolePermission,
  setMemberPermissions,
  setMemberRoles,
  setRolePermissions,
  updatePermission,
  updateRole,
} from "../controllers/rbac.controller";
import { authMiddleware } from "../middlewares/authMiddleware";
import { validateRequest } from "../middlewares/validateRequest";
import { asyncHandler } from "../utils/asyncWrapper";
import {
  assignMemberPermissionSchema,
  createPermissionSchema,
  createRoleSchema,
  firmParamsSchema,
  memberParamsSchema,
  memberPermissionParamsSchema,
  memberRoleParamsSchema,
  paginationQuerySchema,
  permissionParamsSchema,
  roleParamsSchema,
  rolePermissionParamsSchema,
  setMemberPermissionsSchema,
  setMemberRolesSchema,
  setRolePermissionsSchema,
  updatePermissionSchema,
  updateRoleSchema,
} from "../validators/rbac.validation";

const rbacRouter: Router = Router({ mergeParams: true });

rbacRouter.use(authMiddleware);

rbacRouter.post(
  "/roles",
  validateRequest({ params: firmParamsSchema, body: createRoleSchema }),
  asyncHandler(createRole)
);
rbacRouter.get(
  "/roles",
  validateRequest({ params: firmParamsSchema, query: paginationQuerySchema }),
  asyncHandler(listRoles)
);
rbacRouter.get(
  "/roles/:roleId",
  validateRequest({ params: roleParamsSchema }),
  asyncHandler(getRole)
);
rbacRouter.patch(
  "/roles/:roleId",
  validateRequest({ params: roleParamsSchema, body: updateRoleSchema }),
  asyncHandler(updateRole)
);
rbacRouter.delete(
  "/roles/:roleId",
  validateRequest({ params: roleParamsSchema }),
  asyncHandler(deleteRole)
);

rbacRouter.get(
  "/permissions",
  validateRequest({ params: firmParamsSchema, query: paginationQuerySchema }),
  asyncHandler(listPermissions)
);
rbacRouter.post(
  "/permissions",
  validateRequest({ params: firmParamsSchema, body: createPermissionSchema }),
  asyncHandler(createPermission)
);
rbacRouter.patch(
  "/permissions/:permissionId",
  validateRequest({ params: permissionParamsSchema, body: updatePermissionSchema }),
  asyncHandler(updatePermission)
);
rbacRouter.delete(
  "/permissions/:permissionId",
  validateRequest({ params: permissionParamsSchema }),
  asyncHandler(deletePermission)
);

rbacRouter.post(
  "/roles/:roleId/permissions/:permissionId",
  validateRequest({ params: rolePermissionParamsSchema }),
  asyncHandler(addRolePermission)
);
rbacRouter.delete(
  "/roles/:roleId/permissions/:permissionId",
  validateRequest({ params: rolePermissionParamsSchema }),
  asyncHandler(removeRolePermission)
);
rbacRouter.put(
  "/roles/:roleId/permissions",
  validateRequest({ params: roleParamsSchema, body: setRolePermissionsSchema }),
  asyncHandler(setRolePermissions)
);

rbacRouter.post(
  "/members/:memberId/roles/:roleId",
  validateRequest({ params: memberRoleParamsSchema }),
  asyncHandler(addMemberRole)
);
rbacRouter.delete(
  "/members/:memberId/roles/:roleId",
  validateRequest({ params: memberRoleParamsSchema }),
  asyncHandler(removeMemberRole)
);
rbacRouter.put(
  "/members/:memberId/roles",
  validateRequest({ params: memberParamsSchema, body: setMemberRolesSchema }),
  asyncHandler(setMemberRoles)
);

rbacRouter.post(
  "/members/:memberId/permissions",
  validateRequest({ params: memberParamsSchema, body: assignMemberPermissionSchema }),
  asyncHandler(addMemberPermission)
);
rbacRouter.delete(
  "/members/:memberId/permissions/:permissionId",
  validateRequest({ params: memberPermissionParamsSchema }),
  asyncHandler(removeMemberPermission)
);
rbacRouter.put(
  "/members/:memberId/permissions",
  validateRequest({ params: memberParamsSchema, body: setMemberPermissionsSchema }),
  asyncHandler(setMemberPermissions)
);

rbacRouter.get(
  "/me/permissions",
  validateRequest({ params: firmParamsSchema }),
  asyncHandler(getMyPermissions)
);
rbacRouter.get(
  "/members/:memberId/roles",
  validateRequest({ params: memberParamsSchema }),
  asyncHandler(getMemberRoles)
);
rbacRouter.get(
  "/members/:memberId/permissions",
  validateRequest({ params: memberParamsSchema }),
  asyncHandler(getMemberPermissions)
);
rbacRouter.get(
  "/members/:memberId/effective-permissions",
  validateRequest({ params: memberParamsSchema }),
  asyncHandler(getMemberEffectivePermissions)
);
rbacRouter.get(
  "/roles/:roleId/members",
  validateRequest({ params: roleParamsSchema }),
  asyncHandler(getRoleMembers)
);
rbacRouter.get(
  "/permissions/:permissionId/roles",
  validateRequest({ params: permissionParamsSchema }),
  asyncHandler(getPermissionRoles)
);
rbacRouter.get(
  "/permissions/:permissionId/members",
  validateRequest({ params: permissionParamsSchema }),
  asyncHandler(getPermissionMembers)
);

export default rbacRouter;
