import { z } from "zod";

const cuidSchema = z.string().min(1);

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const invitationListQuerySchema = paginationQuerySchema.extend({
  includeExpired: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
});

export const firmParamsSchema = z.object({
  firmId: cuidSchema,
});

export const memberParamsSchema = z.object({
  firmId: cuidSchema,
  memberId: cuidSchema,
});

export const invitationParamsSchema = z.object({
  firmId: cuidSchema,
  invitationId: cuidSchema,
});

export const createFirmSchema = z.object({
  name: z.string().trim().min(1).max(160),
  legalName: z.string().trim().min(1).max(200).optional(),
  slug: z.string().trim().min(1).max(200).optional(),
  registrationNo: z.string().trim().max(80).optional(),
  taxId: z.string().trim().max(80).optional(),
  currencyCode: z.string().trim().length(3).toUpperCase().optional(),
  timezone: z.string().trim().min(1).max(80).optional(),
  valuation: z.enum(["FIFO", "WEIGHTED_AVERAGE", "STANDARD_COST"]).optional(),
});

export const updateFirmSchema = createFirmSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);

export const updateFirmStatusSchema = z.object({
  isActive: z.boolean(),
});

export const updateMemberSchema = z.object({
  title: z.string().trim().min(1).max(120).nullable().optional(),
});

export const updateMemberStatusSchema = z.object({
  status: z.enum(["INVITED", "ACTIVE", "SUSPENDED", "REMOVED"]),
});

export const createInvitationSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  roleHint: z.string().trim().min(1).max(120).optional(),
});

export const acceptInvitationSchema = z.object({
  token: z.string().min(20),
});

const idSchema = z.string().min(1);

export const addressParamsSchema = z.object({
  firmId: idSchema,
});

export const addressDetailParamsSchema = z.object({
  firmId: idSchema,
  addressId: idSchema,
});

export const createAddressSchema = z.object({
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

export const updateAddressSchema = createAddressSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required"
);
