import { z } from "zod";
import { idSchema } from "./common";
const uniqueIdArray = z.array(idSchema).max(200).transform((ids) => Array.from(new Set(ids)));
const resourceSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(120)
  .regex(/^[a-z][a-z0-9]*(\.[a-z][a-z0-9_]*)+$/, "Resource must be dot notation like inventory.read");

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const firmParamsSchema = z.object({ firmId: idSchema });
export const roleParamsSchema = z.object({ firmId: idSchema, roleId: idSchema });
export const memberParamsSchema = z.object({ firmId: idSchema, memberId: idSchema });
export const permissionParamsSchema = z.object({
  firmId: idSchema,
  permissionId: idSchema,
});
export const rolePermissionParamsSchema = z.object({
  firmId: idSchema,
  roleId: idSchema,
  permissionId: idSchema,
});
export const memberRoleParamsSchema = z.object({
  firmId: idSchema,
  memberId: idSchema,
  roleId: idSchema,
});
export const memberPermissionParamsSchema = z.object({
  firmId: idSchema,
  memberId: idSchema,
  permissionId: idSchema,
});

export const createRoleSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(300).nullable().optional(),
});

export const updateRoleSchema = createRoleSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);

export const permissionActionSchema = z.enum([
  "CREATE",
  "READ",
  "UPDATE",
  "DELETE",
  "APPROVE",
  "EXPORT",
  "MANAGE",
]);

export const createPermissionSchema = z.object({
  resource: resourceSchema,
  action: permissionActionSchema,
  description: z.string().trim().max(300).nullable().optional(),
});

export const updatePermissionSchema = z
  .object({
    resource: resourceSchema.optional(),
    action: permissionActionSchema.optional(),
    description: z.string().trim().max(300).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const setRolePermissionsSchema = z.object({
  permissionIds: uniqueIdArray.default([]),
  allowEmpty: z.boolean().default(false),
}).refine((value) => value.permissionIds.length > 0 || value.allowEmpty, {
  message: "Empty permission replacement requires allowEmpty=true",
});

export const setMemberRolesSchema = z.object({
  roleIds: uniqueIdArray.default([]),
  allowEmpty: z.boolean().default(false),
}).refine((value) => value.roleIds.length > 0 || value.allowEmpty, {
  message: "Empty role replacement requires allowEmpty=true",
});

export const setMemberPermissionsSchema = z.object({
  permissions: z
    .array(
      z.object({
        permissionId: idSchema,
        granted: z.boolean().default(true),
      })
    )
    .max(200)
    .superRefine((permissions, ctx) => {
      const seen = new Set<string>();
      for (let index = 0; index < permissions.length; index += 1) {
        const permission = permissions[index];
        if (seen.has(permission.permissionId)) {
          ctx.addIssue({
            code: "custom",
            path: [index, "permissionId"],
            message: "Duplicate permissionId",
          });
        }
        seen.add(permission.permissionId);
      }
    })
    .default([]),
  allowEmpty: z.boolean().default(false),
}).refine((value) => value.permissions.length > 0 || value.allowEmpty, {
  message: "Empty permission replacement requires allowEmpty=true",
});

export const assignMemberPermissionSchema = z.object({
  permissionId: idSchema,
  granted: z.boolean().default(true),
});
