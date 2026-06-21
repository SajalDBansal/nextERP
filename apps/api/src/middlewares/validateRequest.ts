import type { Request, RequestHandler } from "express";
import type { ZodTypeAny } from "zod";
import { ValidationError } from "../utils/apiError";

type RequestSchemas = {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
};

const protectedBodyFields = new Set([
  "id",
  "firmId",
  "createdBy",
  "createdById",
  "actorUserId",
  "createdAt",
  "updatedAt",
  "deletedAt",
  "postedAt",
  "voidedAt",
  "convertedAt",
  "subtotal",
  "taxTotal",
  "taxAmount",
  "discountTotal",
  "shippingTaxTotal",
  "grandTotal",
  "balanceDue",
  "lineTotal",
  "totalCost",
  "journalEntryId",
  "metadata",
  "ipAddress",
  "userAgent",
]);

const collectProtectedFields = (value: unknown, path: string[] = []): Array<Record<string, unknown>> => {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectProtectedFields(item, [...path, String(index)]));
  }

  if (!value || typeof value !== "object") {
    return [];
  }

  return Object.entries(value as Record<string, unknown>).flatMap(([key, nested]) => {
    const fieldPath = [...path, key];
    const current = protectedBodyFields.has(key)
      ? [{ path: fieldPath.join("."), message: "Protected field cannot be provided by clients", code: "protected_field" }]
      : [];

    return [...current, ...collectProtectedFields(nested, fieldPath)];
  });
};

export const validateRequest = (schemas: RequestSchemas): RequestHandler => {
  return (req, _res, next) => {
    if (schemas.body) {
      const protectedFields = collectProtectedFields(req.body);

      if (protectedFields.length > 0) {
        throw new ValidationError("Validation failed", protectedFields);
      }

      req.body = schemas.body.parse(req.body);
    }

    if (schemas.query) {
      req.query = schemas.query.parse(req.query) as Request["query"];
    }

    if (schemas.params) {
      req.params = schemas.params.parse(req.params) as Request["params"];
    }

    next();
  };
};
