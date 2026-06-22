import { z } from "zod";
import { idSchema } from "./common";
const decimalLikeSchema = z.union([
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

export const paymentListQuerySchema = paginationQuerySchema.extend({
  direction: z.enum(["IN", "OUT"]).optional(),
  status: z.enum(["PENDING", "CLEARED", "FAILED", "CANCELLED"]).optional(),
  partyId: idSchema.optional(),
  accountId: idSchema.optional(),
});

export const firmParamsSchema = z.object({ firmId: idSchema });

export const paymentParamsSchema = z.object({
  firmId: idSchema,
  paymentId: idSchema,
});

export const allocationParamsSchema = z.object({
  firmId: idSchema,
  paymentId: idSchema,
  allocationId: idSchema,
});

const allocationObjectSchema = z.object({
  salesInvoiceId: idSchema.optional(),
  purchaseBillId: idSchema.optional(),
  amount: decimalLikeSchema,
});

export const allocationSchema = allocationObjectSchema.refine(
  (value) => Boolean(value.salesInvoiceId) !== Boolean(value.purchaseBillId),
  {
    message: "Allocate to either a sales invoice or a purchase bill",
  },
);

export const createPaymentSchema = z.object({
  partyId: idSchema.nullable().optional(),
  accountId: idSchema,
  direction: z.enum(["IN", "OUT"]),
  method: z.enum([
    "CASH",
    "BANK_TRANSFER",
    "CARD",
    "CHEQUE",
    "UPI",
    "WALLET",
    "OTHER",
  ]),
  status: z.enum(["PENDING", "CLEARED", "FAILED", "CANCELLED"]).optional(),
  paymentNo: z.string().trim().min(1).max(80).optional(),
  paidAt: z.coerce.date().optional(),
  amount: decimalLikeSchema,
  referenceNo: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  allocations: z.array(allocationSchema).max(100).optional(),
});

export const updatePaymentSchema = createPaymentSchema
  .omit({ allocations: true })
  .partial()
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one field is required",
  );

export const updateAllocationSchema = allocationObjectSchema
  .partial()
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one field is required",
  )
  .refine(
    (value) =>
      value.salesInvoiceId === undefined ||
      value.purchaseBillId === undefined ||
      Boolean(value.salesInvoiceId) !== Boolean(value.purchaseBillId),
    {
      message: "Allocate to either a sales invoice or a purchase bill",
    },
  );

export const bankingAccountSchema = z.object({
  parentId: idSchema.nullable().optional(),
  code: z.string().trim().toUpperCase().min(1).max(40),
  name: z.string().trim().min(1).max(160),
  normalBalance: z.enum(["DEBIT", "CREDIT"]).default("DEBIT"),
});
