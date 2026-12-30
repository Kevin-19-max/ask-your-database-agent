import type {
  AccessRequest,
  CellValue,
  Member,
  QueryRecord,
  ResultColumn,
  UserRef,
} from "../../types/domain";

/** Deterministic fixture data. UI components must never import from here. */

export const OWNER: UserRef = {
  id: "u_owner",
  name: "Amara Osei",
  email: "amara@northwind.example",
};
export const REGULAR: UserRef = {
  id: "u_regular",
  name: "Jonas Weber",
  email: "jonas@northwind.example",
};
export const APPLICANT: UserRef = {
  id: "u_applicant",
  name: "Lena Fischer",
  email: "lena@example.org",
};
export const PENDING_USER: UserRef = {
  id: "u_pending",
  name: "Priya Nair",
  email: "priya@example.org",
};

export const WS_MAIN = "ws_northwind";
export const WS_EMPTY = "ws_acme";
export const INVITATION_KEY = "NWD-7K4P-9Q2X-DEMO";

export const num = (v: string | number): CellValue => ({ kind: "number", value: String(v) });
export const txt = (v: string): CellValue => ({ kind: "text", value: v });
export const ts = (v: string): CellValue => ({ kind: "timestamp", value: v });
export const bool = (v: boolean): CellValue => ({ kind: "boolean", value: v });
export const NULL: CellValue = { kind: "null" };
export const EMPTY: CellValue = { kind: "empty" };

export const col = (name: string, dataType: string): ResultColumn => ({ name, dataType });

function record(partial: Partial<QueryRecord> & Pick<QueryRecord, "id" | "question" | "status" | "submittedAt" | "requester">): QueryRecord {
  return {
    requestId: `req_${partial.id}`,
    workspaceId: WS_MAIN,
    operation: "SELECT",
    durationMs: 2400,
    ...partial,
  };
}

const T0 = Date.parse("2026-12-28T09:00:00Z");
const ago = (hours: number) => new Date(T0 + hours * 3_600_000).toISOString();

export function seedHistory(): QueryRecord[] {
  return [
    record({
      id: "q_1042",
      question: "Which products have low inventory?",
      status: "succeeded",
      operation: "SELECT",
      requester: REGULAR,
      submittedAt: ago(1),
      durationMs: 1830,
    }),
    record({
      id: "q_1041",
      question: "Show me the top 10 customers by revenue.",
      status: "succeeded",
      operation: "SELECT",
      requester: OWNER,
      submittedAt: ago(5),
      durationMs: 3110,
    }),
    record({
      id: "q_1040",
      question: "Delete orders placed before 1995.",
      status: "awaiting_confirmation",
      operation: "DELETE",
      requester: OWNER,
      submittedAt: ago(8),
      targetTable: "orders",
    }),
    record({
      id: "q_1039",
      question: "Update the mailing list to include every employee.",
      status: "blocked",
      operation: "UPDATE",
      requester: OWNER,
      submittedAt: ago(26),
      errorMessage: "Statement modifies data in a way policy does not allow.",
    }),
    record({
      id: "q_1038",
      question: "How many orders were cancelled last month?",
      status: "succeeded",
      operation: "SELECT",
      requester: REGULAR,
      submittedAt: ago(30),
      durationMs: 1410,
    }),
    record({
      id: "q_1037",
      question: "Remove supplier 12 from the system.",
      status: "denied",
      operation: "DELETE",
      requester: REGULAR,
      submittedAt: ago(49),
      errorMessage: "Your role allows read-only questions.",
    }),
    record({
      id: "q_1036",
      question: "What was our monthly revenue this year?",
      status: "failed",
      requester: OWNER,
      submittedAt: ago(55),
      errorMessage: "The database did not respond before the execution limit.",
      correlationId: "corr_9f31ad",
    }),
  ];
}

export function seedMembers(): Member[] {
  return [
    {
      id: "m_owner",
      user: OWNER,
      role: "owner",
      status: "active",
      joinedAt: "2026-11-02T10:00:00Z",
    },
    {
      id: "m_regular",
      user: REGULAR,
      role: "regular",
      status: "active",
      joinedAt: "2026-12-04T14:22:00Z",
    },
  ];
}

export function seedRequests(): AccessRequest[] {
  return [
    {
      id: "ar_1",
      requester: PENDING_USER,
      requestedAt: ago(3),
      message: "I work on the sales team and need read access to order data.",
      status: "pending",
    },
    {
      id: "ar_0",
      requester: { id: "u_old", name: "Tomás Silva", email: "tomas@example.org" },
      requestedAt: ago(140),
      status: "rejected",
      decidedAt: ago(138),
    },
  ];
}
