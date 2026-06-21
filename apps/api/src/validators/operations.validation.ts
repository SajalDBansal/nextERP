import { z } from "zod";
import {
  idSchema,
  nonNegativeDecimalLikeSchema,
  positiveDecimalLikeSchema as positiveDecimalSchema,
  signedDecimalLikeSchema,
} from "./common";
const codeSchema = z.string().trim().toUpperCase().min(1).max(40);

export const firmParamsSchema = z.object({ firmId: idSchema });

export const auditLogParamsSchema = z.object({
  firmId: idSchema,
  auditLogId: idSchema,
});

export const auditEntityParamsSchema = z.object({
  firmId: idSchema,
  entityType: z.string().trim().min(1).max(120),
  entityId: idSchema,
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const auditLogQuerySchema = paginationQuerySchema
  .extend({
    action: z.string().trim().min(1).max(120).optional(),
    entityType: z.string().trim().min(1).max(120).optional(),
    actorUserId: idSchema.optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  })
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: "from must be before or equal to to",
    path: ["from"],
  });

const productImportItemSchema = z.object({
  categoryId: idSchema.nullable().optional(),
  unitId: idSchema,
  taxRateId: idSchema.nullable().optional(),
  sku: z.string().trim().toUpperCase().min(1).max(80),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000).nullable().optional(),
  type: z.enum(["STOCKED", "NON_STOCKED", "SERVICE", "BUNDLE"]).optional(),
  status: z.enum(["DRAFT", "ACTIVE", "INACTIVE", "DISCONTINUED"]).optional(),
  barcode: z.string().trim().max(80).nullable().optional(),
  hsnCode: z.string().trim().max(40).nullable().optional(),
  trackLots: z.boolean().optional(),
  allowNegativeStock: z.boolean().optional(),
  reorderLevel: nonNegativeDecimalLikeSchema.nullable().optional(),
  reorderQuantity: nonNegativeDecimalLikeSchema.nullable().optional(),
  defaultCost: nonNegativeDecimalLikeSchema.nullable().optional(),
  defaultPrice: nonNegativeDecimalLikeSchema.nullable().optional(),
  inventoryAccountId: idSchema.nullable().optional(),
  incomeAccountId: idSchema.nullable().optional(),
  expenseAccountId: idSchema.nullable().optional(),
});

const partyImportItemSchema = z.object({
  type: z.enum(["BUYER", "SELLER", "BOTH"]),
  displayName: z.string().trim().min(1).max(180),
  legalName: z.string().trim().min(1).max(220).nullable().optional(),
  email: z.string().trim().email().toLowerCase().nullable().optional(),
  phone: z.string().trim().min(3).max(40).nullable().optional(),
  taxId: z.string().trim().max(80).nullable().optional(),
  openingBalance: signedDecimalLikeSchema.optional(),
  creditLimit: nonNegativeDecimalLikeSchema.nullable().optional(),
  payableAccountId: idSchema.nullable().optional(),
  receivableAccountId: idSchema.nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

const openingStockImportItemSchema = z.object({
  productId: idSchema,
  variantId: idSchema.nullable().optional(),
  warehouseId: idSchema,
  locationId: idSchema.nullable().optional(),
  lotNumber: z.string().trim().min(1).max(120).default("OPENING"),
  expiresOn: z.coerce.date().nullable().optional(),
  quantity: positiveDecimalSchema,
  unitCost: nonNegativeDecimalLikeSchema.nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

const accountImportItemSchema = z.object({
  parentId: idSchema.nullable().optional(),
  code: codeSchema,
  name: z.string().trim().min(1).max(160),
  type: z.enum(["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"]),
  normalBalance: z.enum(["DEBIT", "CREDIT"]),
  isSystem: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export const importProductsSchema = z.object({
  items: z.array(productImportItemSchema).min(1).max(500),
});

export const importPartiesSchema = z.object({
  items: z.array(partyImportItemSchema).min(1).max(500),
});

export const importOpeningStockSchema = z.object({
  occurredAt: z.coerce.date().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  items: z.array(openingStockImportItemSchema).min(1).max(500),
});

export const importAccountsSchema = z.object({
  items: z.array(accountImportItemSchema).min(1).max(500),
});

export const lookupQuerySchema = z.object({
  q: z.string().trim().min(1).max(120).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
