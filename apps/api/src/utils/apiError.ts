export type ErrorDetails = Record<string, unknown> | Array<Record<string, unknown>>;

export class ApiError extends Error {
  statusCode: number;
  code: string;
  details?: ErrorDetails;
  isOperational: boolean;

  constructor(
    statusCode: number,
    message: string,
    code = "API_ERROR",
    details?: ErrorDetails
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;

    Error.captureStackTrace(this, this.constructor);
  }
}

export class BadRequestError extends ApiError {
  constructor(message = "Bad request", details?: ErrorDetails) {
    super(400, message, "BAD_REQUEST", details);
  }
}

export class UnauthorizedError extends ApiError {
  constructor(message = "Unauthorized") {
    super(401, message, "UNAUTHORIZED");
  }
}

export class ForbiddenError extends ApiError {
  constructor(message = "Forbidden") {
    super(403, message, "FORBIDDEN");
  }
}

export class NotFoundError extends ApiError {
  constructor(message = "Resource not found") {
    super(404, message, "NOT_FOUND");
  }
}

export class ConflictError extends ApiError {
  constructor(message = "Resource already exists", details?: ErrorDetails) {
    super(409, message, "CONFLICT", details);
  }
}

export class ValidationError extends ApiError {
  constructor(message = "Validation failed", details?: ErrorDetails) {
    super(422, message, "VALIDATION_ERROR", details);
  }
}

export class TooManyRequestsError extends ApiError {
  constructor(message = "Too many requests") {
    super(429, message, "TOO_MANY_REQUESTS");
  }
}
