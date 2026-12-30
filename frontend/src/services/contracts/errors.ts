/** Typed service error matching the backend error contract (SRS 5.4). */
export class ServiceError extends Error {
  readonly code: string;
  readonly correlationId?: string;
  readonly fieldErrors?: Readonly<Record<string, string>>;
  readonly status?: number;

  constructor(
    code: string,
    message: string,
    options?: {
      correlationId?: string;
      fieldErrors?: Record<string, string>;
      status?: number;
    },
  ) {
    super(message);
    this.name = "ServiceError";
    this.code = code;
    this.correlationId = options?.correlationId;
    this.fieldErrors = options?.fieldErrors;
    this.status = options?.status;
  }
}

export function isServiceError(e: unknown): e is ServiceError {
  return e instanceof ServiceError;
}

export function errorMessage(e: unknown, fallback = "Something went wrong."): string {
  if (e instanceof ServiceError) return e.message;
  if (e instanceof Error) return e.message;
  return fallback;
}
