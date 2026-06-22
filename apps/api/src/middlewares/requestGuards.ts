import type { RequestHandler, Router } from "express";
import { BadRequestError, MethodNotAllowedError, UnsupportedMediaTypeError } from "../utils/apiError";

const bodyMethods = new Set(["POST", "PUT", "PATCH"]);
const writableMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const allowedBodyTypes = [
  "application/json",
  "application/x-www-form-urlencoded",
  "multipart/form-data",
];

export const securityHeaders: RequestHandler = (_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
};

export const rejectUnsupportedContentType: RequestHandler = (req, _res, next) => {
  if (!bodyMethods.has(req.method)) {
    return next();
  }

  const hasBody =
    req.headers["transfer-encoding"] !== undefined ||
    Number(req.headers["content-length"] ?? 0) > 0;

  if (!hasBody) {
    return next();
  }

  if (!req.is(allowedBodyTypes)) {
    return next(new UnsupportedMediaTypeError("Unsupported content type"));
  }

  next();
};

export const rejectUnsupportedApiVersion: RequestHandler = (req, _res, next) => {
  const isSupportedV1 = req.path === "/api/v1" || req.path.startsWith("/api/v1/");

  if (req.path === "/api" || (req.path.startsWith("/api/") && !isSupportedV1)) {
    return next(new BadRequestError("Unsupported API version"));
  }

  next();
};

const normalizeRemainder = (path: string, match: string) => {
  const remainder = path.slice(match.length);

  if (!remainder) {
    return "/";
  }

  return remainder.startsWith("/") ? remainder : `/${remainder}`;
};

const routeAllowsMethod = (methods: Record<string, boolean>, method: string) => {
  if (method === "HEAD" && methods.get) {
    return true;
  }

  return Boolean(methods[method.toLowerCase()]);
};

const addAllowedMethods = (allowed: Set<string>, methods: Record<string, boolean>) => {
  for (const method of Object.keys(methods)) {
    allowed.add(method.toUpperCase());
  }

  if (methods.get) {
    allowed.add("HEAD");
  }
};

const collectAllowedMethods = (stack: unknown[], path: string, method: string, allowed: Set<string>) => {
  for (const layer of stack as Array<{
    regexp?: RegExp;
    route?: { methods: Record<string, boolean> };
    handle?: { stack?: unknown[] };
  }>) {
    if (!layer.regexp) {
      continue;
    }

    layer.regexp.lastIndex = 0;
    const match = layer.regexp.exec(path);

    if (!match) {
      continue;
    }

    if (layer.route) {
      if (!routeAllowsMethod(layer.route.methods, method)) {
        addAllowedMethods(allowed, layer.route.methods);
      }
      continue;
    }

    if (layer.handle?.stack) {
      collectAllowedMethods(
        layer.handle.stack,
        normalizeRemainder(path, match[0]),
        method,
        allowed
      );
    }
  }
};

export const methodNotAllowedMiddleware = (router: Router, mountPath = "/api/v1"): RequestHandler => {
  return (req, res, next) => {
    if (!req.path.startsWith(mountPath)) {
      return next();
    }

    const path = req.path.slice(mountPath.length) || "/";
    const allowed = new Set<string>();

    collectAllowedMethods((router as unknown as { stack?: unknown[] }).stack ?? [], path, req.method, allowed);

    if (allowed.size === 0) {
      return next();
    }

    if (req.method === "OPTIONS") {
      res.setHeader("Allow", Array.from(allowed).sort().join(", "));
      return res.status(204).send();
    }

    res.setHeader("Allow", Array.from(allowed).sort().join(", "));
    next(new MethodNotAllowedError(`Method ${req.method} is not allowed for ${req.originalUrl}`));
  };
};

export const shouldAuditRequest = (method: string) => writableMethods.has(method);
