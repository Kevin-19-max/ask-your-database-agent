/** Single place for proposed product limits (SRS numeric targets). */
export const LIMITS = {
  maxQuestionLength: 2000,
  minMeaningfulChars: 3,
  resultRowCap: 1000,
  resultByteCap: 5 * 1024 * 1024,
  confirmationTtlMs: 5 * 60 * 1000,
  previewSampleRows: 20,
} as const;

export const TRACE_STAGES = [
  { id: "asked", label: "Asked" },
  { id: "schema", label: "Schema" },
  { id: "sql", label: "SQL" },
  { id: "checked", label: "Checked" },
  { id: "confirm", label: "Confirm" },
  { id: "ran", label: "Ran" },
  { id: "result", label: "Result" },
] as const;

export type TraceStageId = (typeof TRACE_STAGES)[number]["id"];

export const QUERY_STATUS_LABEL: Record<string, string> = {
  in_progress: "In Progress",
  awaiting_confirmation: "Awaiting Confirmation",
  cancelled: "Cancelled",
  expired: "Expired",
  succeeded: "Succeeded",
  not_generated: "Not Generated",
  blocked: "Blocked",
  denied: "Denied",
  failed: "Failed",
  timed_out: "Timed Out",
  outcome_unknown: "Outcome Unknown",
};

export const CONNECTION_STATUS_LABEL: Record<string, string> = {
  not_configured: "Not Configured",
  testing: "Testing",
  connected: "Connected",
  failed: "Failed",
  unavailable: "Unavailable",
};

export const CONNECTION_ERROR_LABEL: Record<string, string> = {
  host_not_resolved: "Host not resolved",
  unreachable: "Unreachable",
  timed_out: "Timed out",
  authentication_failed: "Authentication failed",
  database_not_found: "Database not found",
  tls_failure: "TLS failure",
  insufficient_privileges: "Insufficient privileges",
  superuser_refused: "Superuser role refused",
  destination_not_allowed: "Destination not allowed",
  other: "Connection failed",
};
