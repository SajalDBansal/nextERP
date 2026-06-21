import type { RequestHandler } from "express";
import { Prisma, prisma } from "@repo/database";
import { shouldAuditRequest } from "./requestGuards";

const sensitiveKeys = new Set([
  "password",
  "currentPassword",
  "newPassword",
  "token",
  "refreshToken",
  "accessToken",
  "authorization",
]);

const getClientIp = (req: Parameters<RequestHandler>[0]) => {
  const forwardedFor = req.headers["x-forwarded-for"];

  if (Array.isArray(forwardedFor)) {
    return forwardedFor[0] ?? req.ip;
  }

  return forwardedFor?.split(",")[0]?.trim() || req.ip;
};

const sanitize = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(sanitize);
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, nested]) => [
        key,
        sensitiveKeys.has(key) ? "[REDACTED]" : sanitize(nested),
      ])
    );
  }

  return value;
};

const normalizeJson = (value: unknown) => value as Prisma.InputJsonValue;

const parseFirmId = (path: string) => path.match(/^\/api\/v1\/firms\/([^/]+)/)?.[1];

const parseEntity = (path: string) => {
  const parts = path.replace(/^\/api\/v1\//, "").split("/").filter(Boolean);
  const firmsIndex = parts.indexOf("firms");
  const entityParts = firmsIndex >= 0 ? parts.slice(firmsIndex + 2) : parts;

  return entityParts[0] ?? parts[0] ?? "api";
};

const parseEntityId = (path: string) =>
  path
    .split("/")
    .reverse()
    .find((part) => /^c[a-z0-9]{8,}$/i.test(part));

export const auditMutationMiddleware: RequestHandler = (req, res, next) => {
  res.on("finish", () => {
    if (!shouldAuditRequest(req.method) || res.statusCode >= 400) {
      return;
    }

    const firmId = parseFirmId(req.path);
    const entityType = parseEntity(req.path);

    void prisma.auditLog
      .create({
        data: {
          firmId,
          actorUserId: req.user?.id,
          action: `${req.method} ${req.path}`,
          entityType,
          entityId: parseEntityId(req.path),
          ipAddress: getClientIp(req),
          userAgent: req.headers["user-agent"],
          metadata: normalizeJson({
            statusCode: res.statusCode,
            body: sanitize(req.body),
          }),
        },
      })
      .catch((error) => {
        console.error("Failed to write audit log", error);
      });
  });

  next();
};
