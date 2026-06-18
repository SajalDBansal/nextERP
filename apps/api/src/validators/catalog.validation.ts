import { z } from "zod";

const idSchema = z.string().min(1);
const nullableIdSchema = idSchema.nullable().optional();
const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must contain lowercase letters, numbers, and hyphens");
const codeSchema = z.string().trim().toUpperCase().min(1).max(40);
const skuSchema = z.string().trim().toUpperCase().min(1).max(80);
const decimalLikeSchema = z.union([
  z.number().finite(),
  z
    .string()
    .trim()
    .regex(/^-?\d+(\.\d{1,4})?$/, "Must be a decimal value with up to 4 places"),
]);

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const firmParamsSchema = z.object({
  firmId: idSchema,
});

export const categoryParamsSchema = z.object({
  firmId: idSchema,
  categoryId: idSchema,
});

export const unitParamsSchema = z.object({
  firmId: idSchema,
  unitId: idSchema,
});

export const productParamsSchema = z.object({
  firmId: idSchema,
  productId: idSchema,
});

export const variantParamsSchema = z.object({
  firmId: idSchema,
  productId: idSchema,
  variantId: idSchema,
});

export const categoryListQuerySchema = paginationQuerySchema.extend({
  parentId: z.string().min(1).optional(),
  search: z.string().trim().min(1).max(120).optional(),
});

export const createCategorySchema = z.object({
  parentId: nullableIdSchema,
  name: z.string().trim().min(1).max(160),
  slug: slugSchema.optional(),
  description: z.string().trim().max(500).nullable().optional(),
});

export const updateCategorySchema = createCategorySchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);

export const createUnitSchema = z.object({
  name: z.string().trim().min(1).max(120),
  code: codeSchema,
  precision: z.number().int().min(0).max(6).optional(),
});

export const updateUnitSchema = createUnitSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);

export const productListQuerySchema = paginationQuerySchema.extend({
  type: z.enum(["STOCKED", "NON_STOCKED", "SERVICE", "BUNDLE"]).optional(),
  status: z.enum(["DRAFT", "ACTIVE", "INACTIVE", "DISCONTINUED"]).optional(),
  categoryId: z.string().min(1).optional(),
  search: z.string().trim().min(1).max(120).optional(),
});

export const productSearchQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().min(1).max(120),
  status: z.enum(["DRAFT", "ACTIVE", "INACTIVE", "DISCONTINUED"]).optional(),
});

export const productLedgerQuerySchema = paginationQuerySchema.extend({
  variantId: z.string().min(1).optional(),
  warehouseId: z.string().min(1).optional(),
});

export const createProductSchema = z.object({
  categoryId: nullableIdSchema,
  unitId: idSchema,
  taxRateId: nullableIdSchema,
  sku: skuSchema,
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000).nullable().optional(),
  type: z.enum(["STOCKED", "NON_STOCKED", "SERVICE", "BUNDLE"]).optional(),
  status: z.enum(["DRAFT", "ACTIVE", "INACTIVE", "DISCONTINUED"]).optional(),
  barcode: z.string().trim().max(80).nullable().optional(),
  hsnCode: z.string().trim().max(40).nullable().optional(),
  trackLots: z.boolean().optional(),
  allowNegativeStock: z.boolean().optional(),
  reorderLevel: decimalLikeSchema.nullable().optional(),
  reorderQuantity: decimalLikeSchema.nullable().optional(),
  defaultCost: decimalLikeSchema.nullable().optional(),
  defaultPrice: decimalLikeSchema.nullable().optional(),
  inventoryAccountId: nullableIdSchema,
  incomeAccountId: nullableIdSchema,
  expenseAccountId: nullableIdSchema,
});

export const updateProductSchema = createProductSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);

export const updateProductStatusSchema = z.object({
  status: z.enum(["DRAFT", "ACTIVE", "INACTIVE", "DISCONTINUED"]),
});

export const createProductVariantSchema = z.object({
  sku: skuSchema,
  name: z.string().trim().min(1).max(200),
  attributes: z.record(z.string(), z.unknown()).nullable().optional(),
  barcode: z.string().trim().max(80).nullable().optional(),
  isActive: z.boolean().optional(),
});

export const updateProductVariantSchema = createProductVariantSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);
