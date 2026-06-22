import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { ApiError, BadRequestError, NotFoundError, ValidationError } from "../utils/apiError";
import config from "../config/config";

export const notFoundMiddleware: RequestHandler = (req, _res, next) => {
  next(new NotFoundError(`Route ${req.method} ${req.originalUrl} not found`));
};

export const globalErrorMiddleware: ErrorRequestHandler = (error, _req, res, _next) => {
  let normalizedError = error;

  if (error instanceof ZodError) {
    normalizedError = new ValidationError(
      "Validation failed",
      error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
        code: issue.code,
      }))
    );
  }

  if (
    error?.type === "entity.parse.failed" ||
    (error instanceof SyntaxError && "body" in error)
  ) {
    normalizedError = new BadRequestError("Malformed JSON body");
  }

  if (error?.type === "entity.too.large") {
    normalizedError = new BadRequestError("Request body is too large");
  }

  if (error?.code === "LIMIT_FILE_SIZE") {
    normalizedError = new BadRequestError("Uploaded file is too large");
  }

  if (!(normalizedError instanceof ApiError)) {
    normalizedError = new ApiError(
      500,
      config.NODE_ENV === "production" ? "Internal server error" : error.message,
      "INTERNAL_SERVER_ERROR"
    );
  }

  const apiError = normalizedError as ApiError;

  res.status(apiError.statusCode).json({
    success: false,
    error: {
      code: apiError.code,
      message: apiError.message,
      details: apiError.details,
      stack: config.NODE_ENV === "production" ? undefined : apiError.stack,
    },
  });
};
