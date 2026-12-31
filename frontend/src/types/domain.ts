/**
 * Domain model shared by the service contracts, mock implementation and UI.
 * Mirrors the logical entities in SRS section 9.1. All identifiers are opaque
 * strings; the UI never invents identifiers or derives permissions itself.
 */

export type Role = "owner" | "regular" | "applicant";

export interface UserRef {
  readonly id: string;
  readonly name: string;
  readonly email: string;
}

export type WorkspaceState = "pending_connection" | "active";

export interface Workspace {
  readonly id: string;
  readonly name: string;
  readonly state: WorkspaceState;
  readonly myRole: Role;
  readonly memberSince?: string;
}

export type MembershipStatus = "active" | "removed";

export interface Member {
  readonly id: string;
  readonly user: UserRef;
  readonly role: Exclude<Role, "applicant">;
  readonly status: MembershipStatus;
  readonly joinedAt: string;
}

export type ConnectionStatus =
  | "not_configured"
  | "testing"
  | "connected"
  | "failed"
  | "unavailable";

/** Non-secret connection details. The service never returns a password. */
export interface ConnectionDetails {
  readonly status: ConnectionStatus;
  readonly host?: string;
  readonly port?: number;
  readonly database?: string;
  readonly username?: string;
  readonly hasStoredPassword: boolean;
  readonly lastCheckedAt?: string;
  readonly lastErrorCategory?: ConnectionErrorCategory;
  readonly readOnlyCredentialConfigured: boolean;
  readonly fallbackOptIn: boolean;
}

export type ConnectionErrorCategory =
  | "host_not_resolved"
  | "unreachable"
  | "timed_out"
  | "authentication_failed"
  | "database_not_found"
  | "tls_failure"
  | "insufficient_privileges"
  | "superuser_refused"
  | "destination_not_allowed"
  | "other";

export interface ConnectionInput {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly username: string;
  readonly password: string;
}

export interface ReadOnlyCredentialInput {
  readonly username: string;
  readonly password: string;
}

export interface TestConnectionResult {
  readonly ok: boolean;
  readonly category?: ConnectionErrorCategory;
  readonly message: string;
}

export type AccessRequestStatus = "pending" | "approved" | "rejected";

export interface AccessRequest {
  readonly id: string;
  readonly requester: UserRef;
  readonly requestedAt: string;
  readonly message?: string;
  readonly status: AccessRequestStatus;
  readonly decidedAt?: string;
}

/** Own access request status as seen by an applicant. */
export interface MyAccessRequest {
  readonly status: AccessRequestStatus | "none";
  readonly requestedAt?: string;
}

export interface InvitationState {
  readonly hasKey: boolean;
  readonly createdAt?: string;
}

export interface GeneratedInvitation {
  readonly key: string;
  readonly url: string;
  readonly createdAt: string;
}

export type SqlOperation = "SELECT" | "INSERT" | "UPDATE" | "DELETE";

/** SRS 9.2 query execution statuses (canonical, service-reported). */
export type QueryStatus =
  | "in_progress"
  | "awaiting_confirmation"
  | "cancelled"
  | "expired"
  | "succeeded"
  | "not_generated"
  | "blocked"
  | "denied"
  | "failed"
  | "timed_out"
  | "outcome_unknown";

/** Trace rail stages. Order is fixed by the product design. */
export type TraceStage =
  | "asked"
  | "schema"
  | "sql"
  | "checked"
  | "confirm"
  | "ran"
  | "result";

export interface ResultColumn {
  readonly name: string;
  readonly dataType: string;
}

/** Typed cell value so results keep numeric precision and NULL semantics. */
export type CellValue =
  | { readonly kind: "null" }
  | { readonly kind: "empty" }
  | { readonly kind: "text"; readonly value: string }
  | { readonly kind: "number"; readonly value: string }
  | { readonly kind: "boolean"; readonly value: boolean }
  | { readonly kind: "timestamp"; readonly value: string }
  | { readonly kind: "json"; readonly value: string }
  | { readonly kind: "array"; readonly items: readonly CellValue[] }
  | { readonly kind: "binary"; readonly byteSize: number };

export interface QueryResult {
  readonly statement: SqlOperation;
  readonly columns: readonly ResultColumn[];
  readonly rows: ReadonlyArray<readonly CellValue[]>;
  readonly rowCount: number;
  readonly truncated: boolean;
  readonly durationMs: number;
}

export interface WritePreview {
  readonly confirmationId: string;
  readonly operation: Exclude<SqlOperation, "SELECT">;
  readonly targetTable: string;
  readonly affectedCount: number | null;
  readonly sampleColumns?: readonly ResultColumn[];
  readonly sampleRows?: ReadonlyArray<readonly CellValue[]>;
  readonly warnings: readonly string[];
  /** Service-declared bulk flag; never inferred client-side. */
  readonly isBulk: boolean;
  readonly expiresAt: string;
}

export interface QueryRecord {
  readonly id: string;
  readonly requestId: string;
  readonly workspaceId: string;
  readonly requester: UserRef;
  readonly question: string;
  readonly operation?: SqlOperation;
  readonly status: QueryStatus;
  /** Furthest stage the service reports as reached (for in-progress records). */
  readonly currentStage?: TraceStage;
  readonly validationStatus?: "passed" | "rejected" | "not_run";
  readonly executionStartedAt?: string;
  readonly sql?: string;
  readonly targetTable?: string;
  readonly errorMessage?: string;
  readonly correlationId?: string;
  readonly submittedAt: string;
  readonly finishedAt?: string;
  readonly durationMs?: number;
  readonly result?: QueryResult;
  readonly preview?: WritePreview;
  /** Set when the stored record is a historical snapshot. */
  readonly snapshotAt?: string;
}

export interface HistoryFilter {
  readonly before?: number;
  readonly search?: string;
  readonly status?: QueryStatus | "";
  readonly operation?: SqlOperation | "";
  readonly from?: string;
  readonly to?: string;
  readonly requester?: string;
}

export interface HistoryPage {
  readonly nextBefore?: number;
  readonly items: readonly QueryRecord[];
  readonly total: number;
}

export type ConnectionAccessMode = "read_only" | "read_confirmed_write" | "none";

/** What the shell connection line is allowed to disclose per role. */
export interface ConnectionLineData {
  readonly workspaceName: string;
  readonly databaseLabel?: string;
  readonly host?: string;
  readonly status: ConnectionStatus;
  readonly accessMode: ConnectionAccessMode;
}
