import { z } from "zod";

const idSchema = z.string().min(1);
const decimalLikeSchema = z.union([
  z.number().finite(),
  z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,4})?$/, "Must be a decimal value with up to 4 places"),
]);

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const taxRateListQuerySchema = paginationQuerySchema.extend({
  type: z.enum(["SALES", "PURCHASE", "BOTH"]).optional(),
  isActive: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === "true")),
});

export const firmParamsSchema = z.object({
  firmId: idSchema,
});

export const taxRateParamsSchema = z.object({
  firmId: idSchema,
  taxRateId: idSchema,
});

export const createTaxRateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  type: z.enum(["SALES", "PURCHASE", "BOTH"]).optional(),
  rate: decimalLikeSchema,
  taxAccountId: idSchema.nullable().optional(),
  isCompound: z.boolean().optional(),
  isActive: z.boolean().optional(),
  startsOn: z.coerce.date().nullable().optional(),
  endsOn: z.coerce.date().nullable().optional(),
});

export const updateTaxRateSchema = createTaxRateSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);

export const updateTaxRateStatusSchema = z.object({
  isActive: z.boolean(),
});
