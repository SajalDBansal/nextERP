import type { RequestHandler } from "express";
import { TooManyRequestsError } from "../utils/apiError";

type RateLimitOptions = {
  windowMs: number;
  max: number;
  keyPrefix: string;
  keyGenerator?: (req: Parameters<RequestHandler>[0]) => string;
};

type Bucket = {
  count: number;
  resetAt: number;
};

const buckets = new Map<string, Bucket>();

const clientIp = (req: Parameters<RequestHandler>[0]) => {
  const forwardedFor = req.headers["x-forwarded-for"];

  if (Array.isArray(forwardedFor)) {
    return forwardedFor[0] ?? req.ip ?? "unknown";
  }

  return forwardedFor?.split(",")[0]?.trim() || req.ip || "unknown";
};

const cleanup = () => {
  const now = Date.now();

  buckets.forEach((bucket, key) => {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  });
};

setInterval(cleanup, 60_000).unref();

export const createRateLimit = ({
  windowMs,
  max,
  keyPrefix,
  keyGenerator = clientIp,
}: RateLimitOptions): RequestHandler => {
  return (req, res, next) => {
    const now = Date.now();
    const key = `${keyPrefix}:${keyGenerator(req)}`;
    const existing = buckets.get(key);
    const bucket =
      existing && existing.resetAt > now
        ? existing
        : {
            count: 0,
            resetAt: now + windowMs,
          };

    bucket.count += 1;
    buckets.set(key, bucket);

    const remaining = Math.max(max - bucket.count, 0);
    const resetSeconds = Math.ceil(bucket.resetAt / 1000);

    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader("RateLimit-Reset", String(resetSeconds));

    if (bucket.count > max) {
      res.setHeader("Retry-After", String(Math.ceil((bucket.resetAt - now) / 1000)));
      return next(new TooManyRequestsError("Too many requests, please try again later"));
    }

    next();
  };
};

export const globalRateLimit: RequestHandler = createRateLimit({
  keyPrefix: "global",
  windowMs: 15 * 60 * 1000,
  max: 300,
});

export const authRateLimit: RequestHandler = createRateLimit({
  keyPrefix: "auth",
  windowMs: 15 * 60 * 1000,
  max: 30,
});
