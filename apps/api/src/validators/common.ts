import { z } from "zod";

export const idSchema = z
  .string()
  .trim()
  .regex(/^c[a-z0-9]{8,}$/i, "Invalid ID format");

export const nullableIdSchema = idSchema.nullable().optional();

export const signedDecimalLikeSchema = z.union([
  z.number().finite(),
  z
    .string()
    .trim()
    .regex(/^-?\d+(\.\d{1,4})?$/, "Must be a decimal value with up to 4 places"),
]);

export const nonNegativeDecimalLikeSchema = z.union([
  z.number().finite().min(0),
  z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,4})?$/, "Must be a non-negative decimal value"),
]);

export const positiveDecimalLikeSchema = z.union([
  z.number().positive(),
  z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,4})?$/, "Must be a positive decimal value"),
]);
