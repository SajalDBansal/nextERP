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

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const salesListQuerySchema = paginationQuerySchema.extend({
  status: z
    .enum([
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
    ])
    .optional(),
  partyId: idSchema.optional(),
});

export const firmParamsSchema = z.object({
  firmId: idSchema,
});

export const quotationParamsSchema = z.object({
  firmId: idSchema,
  quotationId: idSchema,
});

export const quotationItemParamsSchema = z.object({
  firmId: idSchema,
  quotationId: idSchema,
  itemId: idSchema,
});

export const orderParamsSchema = z.object({
  firmId: idSchema,
  orderId: idSchema,
});

export const orderItemParamsSchema = z.object({
  firmId: idSchema,
  orderId: idSchema,
  itemId: idSchema,
});

export const invoiceParamsSchema = z.object({
  firmId: idSchema,
  invoiceId: idSchema,
});

export const invoiceItemParamsSchema = z.object({
  firmId: idSchema,
  invoiceId: idSchema,
  itemId: idSchema,
});

export const quotationItemSchema = z.object({
  productId: idSchema,
  variantId: idSchema.nullable().optional(),
  taxRateId: idSchema.nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  quantity: positiveDecimalSchema,
  unitPrice: decimalLikeSchema,
  discount: decimalLikeSchema.optional(),
  taxAmount: decimalLikeSchema.optional(),
});

export const updateQuotationItemSchema = quotationItemSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);

export const replaceQuotationItemsSchema = z.object({
  items: z.array(quotationItemSchema).min(1).max(200),
});

export const createQuotationSchema = z.object({
  partyId: idSchema,
  quotationNo: z.string().trim().min(1).max(80).optional(),
  quotationDate: z.coerce.date().optional(),
  validUntil: z.coerce.date().nullable().optional(),
  shippingTotal: decimalLikeSchema.optional(),
  terms: z.string().trim().max(2000).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  items: z.array(quotationItemSchema).max(200).optional(),
});

export const updateQuotationSchema = createQuotationSchema
  .omit({ items: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const updateQuotationStatusSchema = z.object({
  status: z.enum([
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
  ]),
});

export const convertToInvoiceSchema = z.object({
  invoiceNo: z.string().trim().min(1).max(80).optional(),
  invoiceDate: z.coerce.date().optional(),
  dueDate: z.coerce.date().nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export const orderItemSchema = z.object({
  productId: idSchema,
  variantId: idSchema.nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  quantity: positiveDecimalSchema,
  unitPrice: decimalLikeSchema,
  discount: decimalLikeSchema.optional(),
});

export const updateOrderItemSchema = orderItemSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);

export const replaceOrderItemsSchema = z.object({
  items: z.array(orderItemSchema).min(1).max(200),
});

export const createOrderSchema = z.object({
  partyId: idSchema,
  orderNo: z.string().trim().min(1).max(80).optional(),
  orderDate: z.coerce.date().optional(),
  expectedDate: z.coerce.date().nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  items: z.array(orderItemSchema).max(200).optional(),
});

export const updateOrderSchema = createOrderSchema
  .omit({ items: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const updateOrderStatusSchema = updateQuotationStatusSchema;

export const invoiceListQuerySchema = paginationQuerySchema.extend({
  status: z
    .enum(["DRAFT", "ISSUED", "PARTIALLY_PAID", "PAID", "OVERDUE", "CANCELLED", "VOID"])
    .optional(),
  partyId: idSchema.optional(),
});

export const invoiceItemSchema = z.object({
  productId: idSchema,
  variantId: idSchema.nullable().optional(),
  taxRateId: idSchema.nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  quantity: positiveDecimalSchema,
  unitPrice: decimalLikeSchema,
  discount: decimalLikeSchema.optional(),
  taxAmount: decimalLikeSchema.optional(),
});

export const updateInvoiceItemSchema = invoiceItemSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);

export const replaceInvoiceItemsSchema = z.object({
  items: z.array(invoiceItemSchema).min(1).max(200),
});

export const createInvoiceSchema = z.object({
  partyId: idSchema,
  quotationId: idSchema.nullable().optional(),
  salesOrderId: idSchema.nullable().optional(),
  invoiceNo: z.string().trim().min(1).max(80).optional(),
  invoiceDate: z.coerce.date().optional(),
  dueDate: z.coerce.date().nullable().optional(),
  shippingTotal: decimalLikeSchema.optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  items: z.array(invoiceItemSchema).max(200).optional(),
});

export const updateInvoiceSchema = createInvoiceSchema
  .omit({ items: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const updateInvoiceStatusSchema = z.object({
  status: z.enum(["DRAFT", "ISSUED", "PARTIALLY_PAID", "PAID", "OVERDUE", "CANCELLED", "VOID"]),
});
