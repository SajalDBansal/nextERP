import { z } from "zod";

const idSchema = z.string().min(1);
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

const documentStatusSchema = z.enum([
  "DRAFT",
  "PENDING",
  "APPROVED",
  "SENT",
  "ACCEPTED",
  "REJECTED",
  "EXPIRED",
  "PARTIALLY_FULFILLED",
  "FULFILLED",
  "CANCELLED",
  "VOID",
]);

const billStatusSchema = z.enum([
  "DRAFT",
  "ISSUED",
  "PARTIALLY_PAID",
  "PAID",
  "OVERDUE",
  "CANCELLED",
  "VOID",
]);

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const purchaseOrderListQuerySchema = paginationQuerySchema.extend({
  status: documentStatusSchema.optional(),
  partyId: idSchema.optional(),
});

export const purchaseBillListQuerySchema = paginationQuerySchema.extend({
  status: billStatusSchema.optional(),
  partyId: idSchema.optional(),
});

export const firmParamsSchema = z.object({ firmId: idSchema });

export const purchaseOrderParamsSchema = z.object({
  firmId: idSchema,
  orderId: idSchema,
});

export const purchaseOrderItemParamsSchema = z.object({
  firmId: idSchema,
  orderId: idSchema,
  itemId: idSchema,
});

export const purchaseBillParamsSchema = z.object({
  firmId: idSchema,
  billId: idSchema,
});

export const purchaseBillItemParamsSchema = z.object({
  firmId: idSchema,
  billId: idSchema,
  itemId: idSchema,
});

export const purchaseOrderItemSchema = z.object({
  productId: idSchema,
  variantId: idSchema.nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  quantity: positiveDecimalSchema,
  unitCost: decimalLikeSchema,
  discount: decimalLikeSchema.optional(),
});

export const updatePurchaseOrderItemSchema = purchaseOrderItemSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);

export const replacePurchaseOrderItemsSchema = z.object({
  items: z.array(purchaseOrderItemSchema).min(1).max(200),
});

export const createPurchaseOrderSchema = z.object({
  partyId: idSchema,
  orderNo: z.string().trim().min(1).max(80).optional(),
  orderDate: z.coerce.date().optional(),
  expectedDate: z.coerce.date().nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  items: z.array(purchaseOrderItemSchema).max(200).optional(),
});

export const updatePurchaseOrderSchema = createPurchaseOrderSchema
  .omit({ items: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const updatePurchaseOrderStatusSchema = z.object({
  status: documentStatusSchema,
});

export const purchaseBillItemSchema = z.object({
  productId: idSchema,
  variantId: idSchema.nullable().optional(),
  taxRateId: idSchema.nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  quantity: positiveDecimalSchema,
  unitCost: decimalLikeSchema,
  discount: decimalLikeSchema.optional(),
  taxAmount: decimalLikeSchema.optional(),
});

export const updatePurchaseBillItemSchema = purchaseBillItemSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);

export const replacePurchaseBillItemsSchema = z.object({
  items: z.array(purchaseBillItemSchema).min(1).max(200),
});

export const createPurchaseBillSchema = z.object({
  partyId: idSchema,
  purchaseOrderId: idSchema.nullable().optional(),
  billNo: z.string().trim().min(1).max(80).optional(),
  supplierBillNo: z.string().trim().max(120).nullable().optional(),
  billDate: z.coerce.date().optional(),
  dueDate: z.coerce.date().nullable().optional(),
  shippingTotal: decimalLikeSchema.optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  items: z.array(purchaseBillItemSchema).max(200).optional(),
});

export const updatePurchaseBillSchema = createPurchaseBillSchema
  .omit({ items: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const updatePurchaseBillStatusSchema = z.object({
  status: billStatusSchema,
});
