import { z } from "zod";

const idSchema = z.string().min(1);
const codeSchema = z.string().trim().toUpperCase().min(1).max(40);
const decimalLikeSchema = z.union([
  z.number().finite(),
  z
    .string()
    .trim()
    .regex(/^-?\d+(\.\d{1,4})?$/, "Must be a decimal value with up to 4 places"),
]);
const positiveDecimalSchema = z.union([
  z.number().positive(),
  z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,4})?$/, "Must be a positive decimal value"),
]);

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const firmParamsSchema = z.object({
  firmId: idSchema,
});

export const warehouseParamsSchema = z.object({
  firmId: idSchema,
  warehouseId: idSchema,
});

export const locationParamsSchema = z.object({
  firmId: idSchema,
  warehouseId: idSchema,
  locationId: idSchema,
});

export const stockLotParamsSchema = z.object({
  firmId: idSchema,
  lotId: idSchema,
});

export const stockMovementParamsSchema = z.object({
  firmId: idSchema,
  movementId: idSchema,
});

export const warehouseListQuerySchema = paginationQuerySchema.extend({
  isActive: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === "true")),
});

export const createWarehouseSchema = z.object({
  name: z.string().trim().min(1).max(160),
  code: codeSchema,
  addressId: idSchema.nullable().optional(),
  isActive: z.boolean().optional(),
});

export const updateWarehouseSchema = createWarehouseSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);

export const updateWarehouseStatusSchema = z.object({
  isActive: z.boolean(),
});

export const createLocationSchema = z.object({
  name: z.string().trim().min(1).max(160),
  code: codeSchema,
  isActive: z.boolean().optional(),
});

export const updateLocationSchema = createLocationSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);

export const stockLotListQuerySchema = paginationQuerySchema.extend({
  productId: idSchema.optional(),
  variantId: idSchema.optional(),
  warehouseId: idSchema.optional(),
  positiveOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
  expiringBefore: z.coerce.date().optional(),
});

export const createStockLotSchema = z.object({
  productId: idSchema,
  variantId: idSchema.nullable().optional(),
  warehouseId: idSchema,
  locationId: idSchema.nullable().optional(),
  lotNumber: z.string().trim().min(1).max(120),
  expiresOn: z.coerce.date().nullable().optional(),
  unitCost: decimalLikeSchema.nullable().optional(),
});

export const updateStockLotSchema = z
  .object({
    locationId: idSchema.nullable().optional(),
    expiresOn: z.coerce.date().nullable().optional(),
    unitCost: decimalLikeSchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const stockMovementListQuerySchema = paginationQuerySchema.extend({
  productId: idSchema.optional(),
  variantId: idSchema.optional(),
  warehouseId: idSchema.optional(),
  lotId: idSchema.optional(),
  type: z
    .enum([
      "OPENING_BALANCE",
      "PURCHASE_RECEIPT",
      "SALE_ISSUE",
      "PURCHASE_RETURN",
      "SALES_RETURN",
      "TRANSFER_OUT",
      "TRANSFER_IN",
      "ADJUSTMENT_IN",
      "ADJUSTMENT_OUT",
      "PRODUCTION_IN",
      "CONSUMPTION_OUT",
    ])
    .optional(),
});

const adjustmentItemSchema = z.object({
  lotId: idSchema,
  quantity: decimalLikeSchema.refine((value) => Number(value) !== 0, "Quantity cannot be zero"),
  unitCost: decimalLikeSchema.nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export const stockAdjustmentSchema = z.object({
  occurredAt: z.coerce.date().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  items: z.array(adjustmentItemSchema).min(1).max(100),
});

const transferItemSchema = z.object({
  lotId: idSchema,
  toWarehouseId: idSchema,
  toLocationId: idSchema.nullable().optional(),
  quantity: positiveDecimalSchema,
  notes: z.string().trim().max(500).nullable().optional(),
});

export const stockTransferSchema = z.object({
  occurredAt: z.coerce.date().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  items: z.array(transferItemSchema).min(1).max(100),
});

const openingStockItemSchema = z.object({
  productId: idSchema,
  variantId: idSchema.nullable().optional(),
  warehouseId: idSchema,
  locationId: idSchema.nullable().optional(),
  lotNumber: z.string().trim().min(1).max(120),
  expiresOn: z.coerce.date().nullable().optional(),
  quantity: positiveDecimalSchema,
  unitCost: decimalLikeSchema.nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export const openingStockSchema = z.object({
  occurredAt: z.coerce.date().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  items: z.array(openingStockItemSchema).min(1).max(100),
});

export const lowStockQuerySchema = paginationQuerySchema;

export const expiringStockQuerySchema = paginationQuerySchema.extend({
  before: z.coerce.date().optional(),
});
