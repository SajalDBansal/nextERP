import { z } from "zod";
import { idSchema, nonNegativeDecimalLikeSchema as decimalLikeSchema } from "./common";

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const discountListQuerySchema = paginationQuerySchema.extend({
  direction: z.enum(["GIVEN", "RECEIVED"]).optional(),
  scope: z.enum(["DOCUMENT", "ITEM"]).optional(),
  productId: idSchema.optional(),
});

export const firmParamsSchema = z.object({ firmId: idSchema });

export const discountParamsSchema = z.object({
  firmId: idSchema,
  discountId: idSchema,
});

export const quotationDiscountParamsSchema = z.object({
  firmId: idSchema,
  quotationId: idSchema,
});

export const quotationItemDiscountParamsSchema = z.object({
  firmId: idSchema,
  quotationId: idSchema,
  itemId: idSchema,
});

export const invoiceDiscountParamsSchema = z.object({
  firmId: idSchema,
  invoiceId: idSchema,
});

export const invoiceItemDiscountParamsSchema = z.object({
  firmId: idSchema,
  invoiceId: idSchema,
  itemId: idSchema,
});

export const purchaseBillDiscountParamsSchema = z.object({
  firmId: idSchema,
  billId: idSchema,
});

export const purchaseBillItemDiscountParamsSchema = z.object({
  firmId: idSchema,
  billId: idSchema,
  itemId: idSchema,
});

const discountBodySchema = z.object({
  direction: z.enum(["GIVEN", "RECEIVED"]),
  scope: z.enum(["DOCUMENT", "ITEM"]),
  valueType: z.enum(["PERCENTAGE", "FIXED_AMOUNT"]),
  name: z.string().trim().min(1).max(160),
  reason: z.string().trim().max(500).nullable().optional(),
  value: decimalLikeSchema,
  amount: decimalLikeSchema,
  productId: idSchema.nullable().optional(),
  variantId: idSchema.nullable().optional(),
  salesQuotationId: idSchema.nullable().optional(),
  salesQuotationItemId: idSchema.nullable().optional(),
  salesInvoiceId: idSchema.nullable().optional(),
  salesInvoiceItemId: idSchema.nullable().optional(),
  purchaseBillId: idSchema.nullable().optional(),
  purchaseBillItemId: idSchema.nullable().optional(),
  appliedAt: z.coerce.date().optional(),
});

const percentageRange = (value: { valueType: string; value?: unknown; amount?: unknown }) =>
  value.valueType !== "PERCENTAGE" ||
  (Number(value.value) <= 100 && Number(value.amount) <= 100);

export const createDiscountSchema = discountBodySchema.refine(percentageRange, {
  message: "Percentage discounts cannot exceed 100",
  path: ["value"],
});

export const updateDiscountSchema = discountBodySchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required")
  .refine((value) => value.valueType !== "PERCENTAGE" || value.value === undefined || Number(value.value) <= 100, {
    message: "Percentage discounts cannot exceed 100",
    path: ["value"],
  })
  .refine((value) => value.valueType !== "PERCENTAGE" || value.amount === undefined || Number(value.amount) <= 100, {
    message: "Percentage discounts cannot exceed 100",
    path: ["amount"],
  });

export const applyDiscountSchema = z.object({
  valueType: z.enum(["PERCENTAGE", "FIXED_AMOUNT"]),
  name: z.string().trim().min(1).max(160),
  reason: z.string().trim().max(500).nullable().optional(),
  value: decimalLikeSchema,
  amount: decimalLikeSchema,
  appliedAt: z.coerce.date().optional(),
}).refine(percentageRange, {
  message: "Percentage discounts cannot exceed 100",
  path: ["value"],
});
