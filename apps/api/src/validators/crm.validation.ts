import { z } from "zod";
import { idSchema } from "./common";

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

export const partyListQuerySchema = paginationQuerySchema.extend({
  type: z.enum(["BUYER", "SELLER", "BOTH"]).optional(),
  status: z.enum(["ACTIVE", "INACTIVE", "BLOCKED"]).optional(),
  search: z.string().trim().min(1).max(120).optional(),
});

export const firmParamsSchema = z.object({
  firmId: idSchema,
});

export const partyParamsSchema = z.object({
  firmId: idSchema,
  partyId: idSchema,
});

export const partyContactParamsSchema = z.object({
  firmId: idSchema,
  partyId: idSchema,
  contactId: idSchema,
});

export const partyAddressParamsSchema = z.object({
  firmId: idSchema,
  partyId: idSchema,
  addressId: idSchema,
});

export const createPartySchema = z.object({
  type: z.enum(["BUYER", "SELLER", "BOTH"]),
  displayName: z.string().trim().min(1).max(180),
  legalName: z.string().trim().min(1).max(220).nullable().optional(),
  email: z.string().trim().email().toLowerCase().nullable().optional(),
  phone: z.string().trim().min(3).max(40).nullable().optional(),
  taxId: z.string().trim().max(80).nullable().optional(),
  openingBalance: decimalLikeSchema.optional(),
  creditLimit: decimalLikeSchema.nullable().optional(),
  payableAccountId: idSchema.nullable().optional(),
  receivableAccountId: idSchema.nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export const updatePartySchema = createPartySchema
  .omit({ openingBalance: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "At least one field is required");

export const updatePartyStatusSchema = z.object({
  status: z.enum(["ACTIVE", "INACTIVE", "BLOCKED"]),
});

export const createPartyContactSchema = z.object({
  name: z.string().trim().min(1).max(160),
  email: z.string().trim().email().toLowerCase().nullable().optional(),
  phone: z.string().trim().min(3).max(40).nullable().optional(),
  title: z.string().trim().max(120).nullable().optional(),
  isPrimary: z.boolean().optional(),
});

export const updatePartyContactSchema = createPartyContactSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);

export const createPartyAddressSchema = z.object({
  label: z.string().trim().min(1).max(80).optional(),
  line1: z.string().trim().min(1).max(200),
  line2: z.string().trim().max(200).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(),
  state: z.string().trim().max(100).nullable().optional(),
  postalCode: z.string().trim().max(30).nullable().optional(),
  countryCode: z.string().trim().length(2).toUpperCase().optional(),
  isBilling: z.boolean().optional(),
  isShipping: z.boolean().optional(),
});

export const updatePartyAddressSchema = createPartyAddressSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);
