import { z } from "zod";
import { idSchema } from "./common";
const jsonObjectSchema = z.record(z.string(), z.unknown());

export const firmParamsSchema = z.object({ firmId: idSchema });

export const billFormatParamsSchema = z.object({
  firmId: idSchema,
  formatId: idSchema,
});

export const billFormatListQuerySchema = z.object({
  type: z.enum(["SALES_QUOTATION", "SALES_INVOICE", "PURCHASE_BILL"]).optional(),
});

export const createBillFormatSchema = z.object({
  type: z.enum(["SALES_QUOTATION", "SALES_INVOICE", "PURCHASE_BILL"]),
  name: z.string().trim().min(1).max(160),
  isDefault: z.boolean().optional(),
  title: z.string().trim().max(160).nullable().optional(),
  subTitle: z.string().trim().max(240).nullable().optional(),
  termsConditions: z.string().trim().max(5000).nullable().optional(),
  footerNote: z.string().trim().max(1000).nullable().optional(),
  signatureLabel: z.string().trim().max(120).nullable().optional(),
  logoUrl: z.string().trim().url().max(500).nullable().optional(),
  accentColor: z
    .string()
    .trim()
    .regex(/^#(?:[0-9a-fA-F]{3}){1,2}$/, "Must be a hex color")
    .nullable()
    .optional(),
  customFields: jsonObjectSchema.nullable().optional(),
  printSettings: jsonObjectSchema.nullable().optional(),
});

export const updateBillFormatSchema = createBillFormatSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);

export const updateSettingsSchema = z
  .object({
    general: jsonObjectSchema.optional(),
    inventory: jsonObjectSchema.optional(),
    accounting: jsonObjectSchema.optional(),
    tax: jsonObjectSchema.optional(),
    numbering: jsonObjectSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const updateSettingsSectionSchema = jsonObjectSchema.refine(
  (value) => Object.keys(value).length > 0,
  "At least one setting is required"
);

export const numberingNextQuerySchema = z
  .object({
    salesInvoice: z.coerce.boolean().optional(),
    salesQuotation: z.coerce.boolean().optional(),
    salesOrder: z.coerce.boolean().optional(),
    purchaseOrder: z.coerce.boolean().optional(),
    purchaseBill: z.coerce.boolean().optional(),
    payment: z.coerce.boolean().optional(),
    journalEntry: z.coerce.boolean().optional(),
  })
  .refine(
    (value) => Object.values(value).filter(Boolean).length === 1,
    "Exactly one numbering type must be requested"
  );
