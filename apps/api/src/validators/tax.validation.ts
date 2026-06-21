import { z } from "zod";
import { idSchema, nonNegativeDecimalLikeSchema as decimalLikeSchema } from "./common";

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
  rate: decimalLikeSchema.refine((value) => Number(value) <= 100, "Tax rate cannot exceed 100"),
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
