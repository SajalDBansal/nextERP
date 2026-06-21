import { z } from "zod";
import { idSchema } from "./common";

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(50),
});

export const reportQuerySchema = paginationQuerySchema
  .extend({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  })
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: "from must be before or equal to to",
    path: ["from"],
  });

export const firmParamsSchema = z.object({ firmId: idSchema });

export const reportViewParamsSchema = z.object({
  firmId: idSchema,
  reportViewId: idSchema,
});

export const exportParamsSchema = z.object({
  firmId: idSchema,
  reportType: z.string().trim().min(1).max(80),
});

export const reportViewListQuerySchema = paginationQuerySchema.extend({
  type: z
    .enum(["INVENTORY", "SALES", "PURCHASES", "ACCOUNTS", "TAX", "AUDIT"])
    .optional(),
});

export const createReportViewSchema = z.object({
  name: z.string().trim().min(1).max(160),
  type: z.enum(["INVENTORY", "SALES", "PURCHASES", "ACCOUNTS", "TAX", "AUDIT"]),
  filters: z.record(z.string(), z.unknown()).nullable().optional(),
  columns: z.record(z.string(), z.unknown()).nullable().optional(),
  isShared: z.boolean().optional(),
});

export const updateReportViewSchema = createReportViewSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);
