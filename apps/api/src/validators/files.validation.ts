import { z } from "zod";
import { idSchema } from "./common";

export const fileAssetKindSchema = z.enum([
  "GENERAL",
  "FIRM_LOGO",
  "BILL_FORMAT_LOGO",
  "DOCUMENT_PDF",
  "REPORT_EXPORT",
  "IMPORT_SOURCE",
  "IMPORT_ERROR",
  "ATTACHMENT",
]);

export const firmParamsSchema = z.object({
  firmId: idSchema,
});

export const fileParamsSchema = z.object({
  firmId: idSchema,
  fileId: idSchema,
});

export const fileListQuerySchema = z.object({
  kind: fileAssetKindSchema.optional(),
  ownerType: z.string().trim().min(1).max(64).optional(),
  ownerId: z.string().trim().min(1).max(128).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const uploadFileBodySchema = z.object({
  kind: fileAssetKindSchema.default("GENERAL"),
  ownerType: z.string().trim().min(1).max(64).optional(),
  ownerId: z.string().trim().min(1).max(128).optional(),
  metadata: z.string().trim().max(8000).optional(),
});
