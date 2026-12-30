import type {
  AccessRequest,
  ConnectionDetails,
  Member,
  MyAccessRequest,
  QueryRecord,
  UserRef,
  Workspace,
} from "../../types/domain";
import {
  APPLICANT,
  INVITATION_KEY,
  OWNER,
  REGULAR,
  WS_EMPTY,
  WS_MAIN,
  seedHistory,
  seedMembers,
  seedRequests,
} from "./fixtures";
import { matchScenario } from "./scenarios";

/**
 * In-memory mock state shared by every persona view. It lives only in module
 * memory: a page reload resets every simulated mutation.
 */

interface WorkspaceRow {
  id: string;
  name: string;
  ownerId: string;
  state: Workspace["state"];
}

interface InvitationRow {
  key: string | null;
  createdAt?: string;
}

interface ConfirmationRow {
  confirmationId: string;
  queryId: string;
  workspaceId: string;
  ownerId: string;
  used: boolean;
}

export interface MockDb {
  workspaces: WorkspaceRow[];
  /** userId → workspaceId → role */
  memberships: Map<string, Map<string, Member>>;
  connections: Map<string, ConnectionDetails>;
  queries: Map<string, QueryRecord>;
  confirmations: Map<string, ConfirmationRow>;
  requests: Map<string, AccessRequest[]>;
  applicantRequests: Map<string, MyAccessRequest>;
  invitations: Map<string, InvitationRow>;
  seq: number;
}

function membersMap(): MockDb["memberships"] {
  const m = new Map<string, Map<string, Member>>();
  for (const member of seedMembers()) {
    const inner = m.get(member.user.id) ?? new Map<string, Member>();
    inner.set(WS_MAIN, member);
    m.set(member.user.id, inner);
  }
  // Owner also owns the not-yet-connected workspace.
  m.get(OWNER.id)?.set(WS_EMPTY, {
    id: "m_owner_acme",
    user: OWNER,
    role: "owner",
    status: "active",
    joinedAt: "2026-12-27T08:00:00Z",
  });
  return m;
}

function attachResults(records: QueryRecord[]): QueryRecord[] {
  return records.map((r) => {
    if (r.status !== "succeeded") return r;
    const s = matchScenario(r.question);
    if (!s || s.plan.kind !== "read") return r;
    return {
      ...r,
      sql: s.plan.sql,
      result: s.plan.result,
      finishedAt: new Date(Date.parse(r.submittedAt) + (r.durationMs ?? 0)).toISOString(),
    };
  }).map((r) => {
    if (r.status !== "awaiting_confirmation") return r;
    // Seeded old preview has long expired: show it honestly as Expired.
    return {
      ...r,
      status: "expired",
      sql: "DELETE FROM orders\nWHERE order_date < date '1995-01-01';",
      errorMessage: "The confirmation window passed before the write was confirmed. Nothing was executed.",
      finishedAt: new Date(Date.parse(r.submittedAt) + 5 * 60_000).toISOString(),
    };
  });
}

export function createMockDb(): MockDb {
  const queries = new Map<string, QueryRecord>();
  for (const r of attachResults(seedHistory())) queries.set(r.id, r);
  return {
    workspaces: [
      { id: WS_MAIN, name: "Northwind Trading", ownerId: OWNER.id, state: "active" },
      { id: WS_EMPTY, name: "Acme Field Ops", ownerId: OWNER.id, state: "pending_connection" },
    ],
    memberships: membersMap(),
    connections: new Map<string, ConnectionDetails>([
      [
        WS_MAIN,
        {
          status: "connected",
          host: "pg-prod-01.northwind.internal",
          port: 5432,
          database: "northwind",
          username: "ayda_owner",
          hasStoredPassword: true,
          lastCheckedAt: "2026-12-29T08:12:00Z",
          readOnlyCredentialConfigured: true,
          fallbackOptIn: false,
        },
      ],
      [
        WS_EMPTY,
        {
          status: "not_configured",
          hasStoredPassword: false,
          readOnlyCredentialConfigured: false,
          fallbackOptIn: false,
        },
      ],
    ]),
    queries,
    confirmations: new Map(),
    requests: new Map([[WS_MAIN, seedRequests()]]),
    applicantRequests: new Map(),
    invitations: new Map<string, InvitationRow>([
      [WS_MAIN, { key: INVITATION_KEY, createdAt: "2026-12-20T10:00:00Z" }],
      [WS_EMPTY, { key: null }],
    ]),
    seq: 1043,
  };
}

export const PERSONA_USERS: Record<"owner" | "regular" | "applicant", UserRef> = {
  owner: OWNER,
  regular: REGULAR,
  applicant: APPLICANT,
};
