import { z } from "zod";
import { idSchema } from "./common";
const decimalLikeSchema = z.union([
  z.number().finite(),
  z
    .string()
    .trim()
    .regex(
      /^-?\d+(\.\d{1,4})?$/,
      "Must be a decimal value with up to 4 places",
    ),
]);

const journalLineObjectSchema = z.object({
  accountId: idSchema,
  partyId: idSchema.nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  debit: decimalLikeSchema.optional(),
  credit: decimalLikeSchema.optional(),
});

const journalLineSchemaBase = journalLineObjectSchema
  .refine(
    (value) => Number(value.debit ?? 0) > 0 || Number(value.credit ?? 0) > 0,
    {
      message: "Debit or credit is required",
    },
  )
  .refine(
    (value) => !(Number(value.debit ?? 0) > 0 && Number(value.credit ?? 0) > 0),
    {
      message: "A line cannot have both debit and credit",
    },
  );

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const reportQuerySchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export const firmParamsSchema = z.object({ firmId: idSchema });

export const fiscalYearParamsSchema = z.object({
  firmId: idSchema,
  fiscalYearId: idSchema,
});

export const accountParamsSchema = z.object({
  firmId: idSchema,
  accountId: idSchema,
});

export const partyLedgerParamsSchema = z.object({
  firmId: idSchema,
  partyId: idSchema,
});

export const journalEntryParamsSchema = z.object({
  firmId: idSchema,
  entryId: idSchema,
});

export const journalLineParamsSchema = z.object({
  firmId: idSchema,
  entryId: idSchema,
  lineId: idSchema,
});

const fiscalYearObjectSchema = z.object({
  name: z.string().trim().min(1).max(120),
  startsOn: z.coerce.date(),
  endsOn: z.coerce.date(),
});

export const createFiscalYearSchema = fiscalYearObjectSchema.refine(
  (value) => value.startsOn <= value.endsOn,
  {
    message: "Fiscal year start date must be before end date",
  },
);

export const updateFiscalYearSchema = fiscalYearObjectSchema
  .partial()
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one field is required",
  )
  .refine(
    (value) =>
      !value.startsOn || !value.endsOn || value.startsOn <= value.endsOn,
    {
      message: "Fiscal year start date must be before end date",
    },
  );

export const accountListQuerySchema = paginationQuerySchema.extend({
  type: z
    .enum(["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"])
    .optional(),
  isActive: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === "true")),
});

export const createAccountSchema = z.object({
  parentId: idSchema.nullable().optional(),
  code: z.string().trim().toUpperCase().min(1).max(40),
  name: z.string().trim().min(1).max(160),
  type: z.enum(["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"]),
  normalBalance: z.enum(["DEBIT", "CREDIT"]),
  isSystem: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export const updateAccountSchema = createAccountSchema
  .partial()
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one field is required",
  );

export const updateAccountStatusSchema = z.object({
  isActive: z.boolean(),
});

export const journalEntryListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(["DRAFT", "POSTED", "VOID"]).optional(),
  fiscalYearId: idSchema.optional(),
  sourceType: z.string().trim().min(1).max(80).optional(),
});

export const createJournalEntrySchema = z.object({
  fiscalYearId: idSchema.nullable().optional(),
  entryNo: z.string().trim().min(1).max(80).optional(),
  entryDate: z.coerce.date(),
  memo: z.string().trim().max(1000).nullable().optional(),
  sourceType: z.string().trim().max(80).nullable().optional(),
  sourceId: z.string().trim().max(120).nullable().optional(),
  lines: z.array(journalLineSchemaBase).max(200).optional(),
});

export const updateJournalEntrySchema = createJournalEntrySchema
  .omit({ lines: true })
  .partial()
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one field is required",
  );

export const createJournalLineSchema = journalLineSchemaBase;

export const updateJournalLineSchema = journalLineObjectSchema
  .partial()
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one field is required",
  )
  .refine(
    (value) => Number(value.debit ?? 0) > 0 || Number(value.credit ?? 0) > 0,
    {
      message: "Debit or credit is required",
    },
  )
  .refine(
    (value) => !(Number(value.debit ?? 0) > 0 && Number(value.credit ?? 0) > 0),
    {
      message: "A line cannot have both debit and credit",
    },
  );

export const replaceJournalLinesSchema = z.object({
  lines: z.array(journalLineSchemaBase).min(2).max(200),
});
