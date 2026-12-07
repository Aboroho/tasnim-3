export class AppError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
  }
}

export class ValidationError extends AppError {
  constructor(message = "Some of the details are not valid.", readonly fieldErrors?: Record<string, string[]>) {
    super("VALIDATION_ERROR", message, 422);
    this.name = "ValidationError";
  }
}

export class NotFoundError extends AppError {
  constructor(entity = "Record") {
    super("NOT_FOUND", `${entity} was not found.`, 404);
    this.name = "NotFoundError";
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You do not have permission to do that.") {
    super("FORBIDDEN", message, 403);
    this.name = "ForbiddenError";
  }
}

export class StockError extends AppError {
  constructor(message: string) {
    super("INSUFFICIENT_STOCK", message, 409);
    this.name = "StockError";
  }
}

export class ConflictError extends AppError {
  constructor(message: string, code = "CONFLICT") {
    super(code, message, 409);
    this.name = "ConflictError";
  }
}

/** Action result shape used by all server actions (never throws to the client). */
export type ActionResult<T = undefined> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

export function toActionError(error: unknown): { ok: false; error: string; fieldErrors?: Record<string, string[]> } {
  if (error instanceof AppError) {
    return { ok: false, error: error.message, fieldErrors: (error as ValidationError).fieldErrors };
  }
  if (error instanceof Error) {
    if (process.env.NODE_ENV !== "production") {
      console.error("[action-error]", error);
      return { ok: false, error: error.message };
    }
    return { ok: false, error: "Something went wrong. Please try again." };
  }
  return { ok: false, error: "Something went wrong. Please try again." };
}

export type ActionState<T = undefined> = ActionResult<T> | null;
