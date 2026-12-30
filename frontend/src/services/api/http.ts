import { ServiceError } from "../contracts/errors";

/** Development-only persona header. Not authentication; see backend app/identity. */
export const PERSONA_HEADER = "X-AYDA-Dev-Persona";
const API_BASE = "/api/v1";

interface ErrorEnvelope {
  readonly error?: {
    readonly code?: string;
    readonly message?: string;
    readonly correlation_id?: string;
    readonly field_errors?: ReadonlyArray<{ field: string; message: string }>;
  };
}

export interface ApiClient {
  get<T>(path: string, signal?: AbortSignal): Promise<T>;
  post<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T>;
}

/**
 * Minimal JSON client. Errors become ServiceError with the backend's safe code, message and
 * correlation ID. No credentials or tokens are held in the browser.
 */
export function createApiClient(identity: string | null, fetchImpl: typeof fetch = fetch): ApiClient {
  async function request<T>(method: "GET" | "POST", path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (identity) headers[PERSONA_HEADER] = identity;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let response: Response;
    try {
      response = await fetchImpl(`${API_BASE}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
        credentials: "same-origin",
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw error;
      throw new ServiceError("network_unavailable", "The backend could not be reached. Check that the API server is running.");
    }
    if (response.ok) return (await response.json()) as T;
    let envelope: ErrorEnvelope = {};
    try {
      envelope = (await response.json()) as ErrorEnvelope;
    } catch {
      // Non-JSON error bodies (e.g. a proxy failure) fall through to the generic message.
    }
    const fieldErrors = Object.fromEntries((envelope.error?.field_errors ?? []).map((f) => [f.field, f.message]));
    throw new ServiceError(
      envelope.error?.code ?? `http_${response.status}`,
      envelope.error?.message ?? "The request could not be completed.",
      { correlationId: envelope.error?.correlation_id, fieldErrors, status: response.status },
    );
  }
  return {
    get: (path, signal) => request("GET", path, undefined, signal),
    post: (path, body, signal) => request("POST", path, body, signal),
  };
}
