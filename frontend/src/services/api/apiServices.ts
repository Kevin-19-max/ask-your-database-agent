import type {
  AccessRequest,
  AccessRequestStatus,
  CellValue,
  ConnectionDetails,
  ConnectionLineData,
  ConnectionStatus,
  HistoryFilter,
  Member,
  MyAccessRequest,
  QueryRecord,
  QueryStatus,
  Role,
  TraceStage,
  UserRef,
  Workspace,
} from "../../types/domain";
import { ServiceError } from "../contracts/errors";
import type { Capabilities, Services, UserPreferences } from "../contracts/services";
import type { ApiClient } from "./http";

/** Backend V1 response shapes (backend/app/api/v1/schemas.py). */
export type ApiRole = "owner" | "regular_user" | "applicant";

export interface ApiAccessRequest {
  id: number;
  requester: string;
  status: AccessRequestStatus;
  requested_at: string;
  decided_at: string | null;
}

export interface ApiMe {
  user: { id: number; sign_in_identifier: string };
  role: ApiRole;
  workspace: { id: number; name: string } | null;
  access_request: ApiAccessRequest | null;
  identity_mode: string;
}

interface ApiWorkspace {
  id: number;
  name: string;
  my_role: ApiRole;
  examples: string[];
  connection: { status: "connected" | "unavailable" | "not_configured"; provider: string | null; database: string | null };
}

interface ApiMember {
  user_id: number;
  sign_in_identifier: string;
  role: "owner" | "regular_user";
  state: "active" | "removed";
  joined_at: string;
}

interface ApiQuerySummary {
  id: number;
  question: string;
  operation: string | null;
  status: QueryStatus;
  error_code: string | null;
  requester: string;
  submitted_at: string;
  duration_ms: number | null;
}

interface ApiQueryDetail extends ApiQuerySummary {
  validation_status: QueryRecord["validationStatus"];
  stopped_at: TraceStage | null;
  sql: string | null;
  execution_started_at: string | null;
  execution_finished_at: string | null;
  result: {
    columns: string[];
    rows: ReadonlyArray<readonly CellValue[]>;
    row_count: number;
    truncated: boolean;
    truncation_reason: string | null;
  } | null;
}

export const V1_CAPABILITIES: Capabilities = {
  invitations: false,
  connectionManagement: false,
  memberRemoval: false,
  workspaceRename: false,
  writes: false,
};

export const toRole = (role: ApiRole): Role => (role === "regular_user" ? "regular" : role);

function user(identifier: string): UserRef {
  const name = identifier.split("@")[0].split(".")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
  return { id: identifier, name, email: identifier };
}

const ERROR_TEXT: Record<string, string> = {
  invalid_question: "The question contains unsupported characters.",
  question_requires_text: "Ask a question in plain language instead of entering SQL.",
  sql_not_generated: "The question is ambiguous or cannot be answered from the available schema.",
  llm_not_configured: "Azure OpenAI is not configured. Check the endpoint, deployment and API key on the backend.",
  llm_configuration_error: "Azure OpenAI refused the request. Check the backend deployment and credentials.",
  llm_rate_limited: "Azure OpenAI is at its request limit. Try again later.",
  llm_timeout: "SQL generation timed out. Nothing ran against the database.",
  llm_invalid_response: "Azure OpenAI did not return a usable statement. Nothing was executed.",
  llm_invalid_input: "This input cannot be sent for SQL generation.",
  llm_unavailable: "Azure OpenAI could not complete the request. Nothing was executed.",
  workspace_access_denied: "Access changed before the query could run.",
  target_query_rejected: "The generated SQL was blocked by the read-only policy. Nothing was run.",
  target_query_failed: "The query failed on the database. No data was changed.",
  target_query_timeout: "The query took longer than the time limit and was stopped.",
  target_unavailable: "The database is not available right now. Nothing was run.",
};

function toRecord(workspaceId: string, d: ApiQuerySummary | ApiQueryDetail): QueryRecord {
  const detail = "sql" in d ? d : undefined;
  return {
    id: String(d.id),
    requestId: String(d.id),
    workspaceId,
    requester: user(d.requester),
    question: d.question,
    operation: d.operation === "select" ? "SELECT" : undefined,
    status: d.status,
    currentStage: detail?.stopped_at ?? undefined,
    validationStatus: detail?.validation_status,
    executionStartedAt: detail?.execution_started_at ?? undefined,
    sql: detail?.sql ?? undefined,
    errorMessage: d.error_code ? (ERROR_TEXT[d.error_code] ?? "The question could not be completed.") : undefined,
    submittedAt: d.submitted_at,
    finishedAt: detail?.execution_finished_at ?? undefined,
    snapshotAt: detail?.result ? detail.execution_finished_at ?? undefined : undefined,
    durationMs: d.duration_ms ?? undefined,
    result: detail?.result
      ? {
          statement: "SELECT",
          columns: detail.result.columns.map((name) => ({ name, dataType: "" })),
          rows: detail.result.rows,
          rowCount: detail.result.row_count,
          truncated: detail.result.truncated,
          durationMs: d.duration_ms ?? 0,
        }
      : undefined,
  };
}

const toRequest = (r: ApiAccessRequest): AccessRequest => ({
  id: String(r.id),
  requester: user(r.requester),
  requestedAt: r.requested_at,
  status: r.status,
  decidedAt: r.decided_at ?? undefined,
});

const CONNECTION_STATUS: Record<ApiWorkspace["connection"]["status"], ConnectionStatus> = {
  connected: "connected",
  unavailable: "unavailable",
  not_configured: "not_configured",
};

function notInV1(): never {
  throw new ServiceError("not_available_in_v1", "This feature is not part of version 1.");
}

/** Recent history window fetched for client-side filtering (API paginates newest first). */
const HISTORY_WINDOW = 100;

export function createApiServices(api: ApiClient, me: ApiMe): Services {
  let preferences: UserPreferences = { timeFormat: "24h", tableDensity: "comfortable", reduceMotion: false };
  // Workspace, connection line and examples share one request when mounted together.
  let pending: Promise<ApiWorkspace> | undefined;
  const workspace = () => {
    pending ??= api.get<ApiWorkspace>("/workspace").finally(() => { pending = undefined; });
    return pending;
  };
  const detail = async (workspaceId: string, id: string) =>
    toRecord(workspaceId, await api.get<ApiQueryDetail>(`/queries/${encodeURIComponent(id)}`));

  return {
    mode: "api",
    capabilities: V1_CAPABILITIES,
    session: { user: user(me.user.sign_in_identifier), persona: toRole(me.role) },

    workspaces: {
      async listWorkspaces() {
        const w = await workspace();
        return [{ id: String(w.id), name: w.name, state: "active", myRole: toRole(w.my_role) } satisfies Workspace];
      },
      async getWorkspace() {
        const w = await workspace();
        return { id: String(w.id), name: w.name, state: "active", myRole: toRole(w.my_role) };
      },
      renameWorkspace: notInV1,
    },

    connection: {
      async getDetails(): Promise<ConnectionDetails> {
        const w = await workspace();
        return {
          status: CONNECTION_STATUS[w.connection.status],
          database: w.connection.database ?? undefined,
          hasStoredPassword: false,
          readOnlyCredentialConfigured: false,
          fallbackOptIn: false,
        };
      },
      async getConnectionLine(): Promise<ConnectionLineData> {
        const w = await workspace();
        return {
          workspaceName: w.name,
          databaseLabel: w.connection.database ?? undefined,
          status: CONNECTION_STATUS[w.connection.status],
          accessMode: "read_only",
        };
      },
      test: notInV1,
      save: notInV1,
      retest: notInV1,
      testReadOnly: notInV1,
      saveReadOnly: notInV1,
      removeReadOnly: notInV1,
      setFallbackOptIn: notInV1,
    },

    queries: {
      async listExamples() {
        const { examples } = await workspace();
        return [{ intent: "Sample database", questions: examples }];
      },
      async submit(workspaceId, question, options) {
        const d = await api.post<ApiQueryDetail>("/queries", { question }, options?.signal);
        return toRecord(workspaceId, d);
      },
      get: detail,
      // V1 runs synchronously: submit returns the finished record, so there is nothing to cancel.
      async cancel(workspaceId, queryId) {
        return detail(workspaceId, queryId);
      },
      subscribe() {
        return () => undefined;
      },
    },

    confirmations: { confirm: notInV1, decline: notInV1 },

    history: {
      async list(workspaceId, filter: HistoryFilter) {
        const before = filter.before ? `&before=${filter.before}` : "";
        const page = await api.get<{ items: ApiQuerySummary[]; next_before: number | null }>(
          `/queries?limit=${HISTORY_WINDOW}${before}`,
        );
        const search = filter.search?.trim().toLowerCase() ?? "";
        const items = page.items
          .map((s) => toRecord(workspaceId, s))
          .filter((r) => !search || r.id.includes(search) || r.question.toLowerCase().includes(search))
          .filter((r) => !filter.status || r.status === filter.status)
          .filter((r) => !filter.operation || r.operation === filter.operation)
          .filter((r) => !filter.requester || r.requester.id === filter.requester)
          .filter((r) => !filter.from || r.submittedAt >= filter.from)
          .filter((r) => !filter.to || r.submittedAt.slice(0, 10) <= filter.to);
        return { items, total: items.length, nextBefore: page.next_before ?? undefined };
      },
      get: detail,
    },

    members: {
      async listMembers() {
        const members = await api.get<ApiMember[]>("/workspace/members");
        return members.map(
          (m): Member => ({
            id: String(m.user_id),
            user: user(m.sign_in_identifier),
            role: m.role === "owner" ? "owner" : "regular",
            status: m.state,
            joinedAt: m.joined_at,
          }),
        );
      },
      removeMember: notInV1,
      async listRequests() {
        return (await api.get<ApiAccessRequest[]>("/workspace/access-requests")).map(toRequest);
      },
      async decideRequest(_workspaceId, requestId, decision) {
        return toRequest(await api.post<ApiAccessRequest>(`/workspace/access-requests/${encodeURIComponent(requestId)}/${decision}`));
      },
    },

    invitations: { get: notInV1, generate: notInV1 },

    // V1 has no invitation keys: the key argument is ignored and the request targets the
    // single configured workspace.
    join: {
      check: notInV1,
      async requestAccess(): Promise<MyAccessRequest> {
        const created = await api.post<ApiAccessRequest>("/access-requests");
        return { status: created.status, requestedAt: created.requested_at };
      },
      async myStatus(): Promise<MyAccessRequest> {
        const mine = await api.get<ApiAccessRequest | null>("/access-requests/mine");
        return mine ? { status: mine.status, requestedAt: mine.requested_at } : { status: "none" };
      },
    },

    // Display preferences are local to this browser tab; they are not sent to the backend.
    settings: {
      async getPreferences() {
        return preferences;
      },
      async savePreferences(next) {
        preferences = next;
        return preferences;
      },
    },
  };
}
