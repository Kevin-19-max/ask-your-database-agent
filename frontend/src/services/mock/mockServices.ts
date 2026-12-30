import type {
  AccessRequest,
  ConnectionDetails,
  ConnectionErrorCategory,
  ConnectionInput,
  ConnectionLineData,
  HistoryFilter,
  Member,
  QueryRecord,
  ReadOnlyCredentialInput,
  Role,
  TestConnectionResult,
  TraceStage,
  Workspace,
} from "../../types/domain";
import { ServiceError } from "../contracts/errors";
import { ALL_CAPABILITIES, type Services, type UserPreferences } from "../contracts/services";
import { CONNECTION_ERROR_LABEL } from "../../utils/constants";
import { createMockDb, PERSONA_USERS, type MockDb } from "./mockDb";
import { exampleGroups, matchScenario, type ScenarioPlan } from "./scenarios";
import { WS_MAIN } from "./fixtures";

export interface MockOptions {
  readonly persona: Role;
  /** Multiplier for simulated latency; 0 makes the mock immediate (tests). */
  readonly latencyScale?: number;
  readonly db?: MockDb;
}

let sharedDb: MockDb | null = null;
let prefs: UserPreferences = { timeFormat: "24h", tableDensity: "comfortable", reduceMotion: false };
/** Module-scoped state: survives persona switches, resets on page reload. */
export function getSharedMockDb(): MockDb {
  sharedDb ??= createMockDb();
  return sharedDb;
}

const NOT_FOUND = () => new ServiceError("not_found", "This item was not found or you do not have access to it.", { status: 404 });
const FORBIDDEN = () => new ServiceError("forbidden", "Your role does not allow this action.", { status: 403 });

const abortError = () => new DOMException("The operation was aborted.", "AbortError");

export function createMockServices(opts: MockOptions): Services {
  const db = opts.db ?? getSharedMockDb();
  const scale = opts.latencyScale ?? 1;
  const me = PERSONA_USERS[opts.persona];
  const listeners = new Map<string, Set<(r: QueryRecord) => void>>();

  const delay = (ms: number, signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(abortError());
      const t = setTimeout(resolve, ms * scale);
      signal?.addEventListener("abort", () => {
        clearTimeout(t);
        reject(abortError());
      }, { once: true });
    });

  // ---- access helpers ---------------------------------------------------
  const membership = (workspaceId: string): Member | undefined => {
    const m = db.memberships.get(me.id)?.get(workspaceId);
    return m && m.status === "active" ? m : undefined;
  };
  const requireMember = (workspaceId: string): Member => {
    const m = membership(workspaceId);
    if (!m) throw NOT_FOUND();
    return m;
  };
  const requireOwner = (workspaceId: string): Member => {
    const m = requireMember(workspaceId);
    if (m.role !== "owner") throw FORBIDDEN();
    return m;
  };
  const toWorkspace = (id: string): Workspace => {
    const w = db.workspaces.find((x) => x.id === id);
    const m = membership(id);
    if (!w || !m) throw NOT_FOUND();
    return { id: w.id, name: w.name, state: w.state, myRole: m.role, memberSince: m.joinedAt };
  };
  const visibleRecord = (workspaceId: string, r: QueryRecord | undefined): QueryRecord => {
    const m = requireMember(workspaceId);
    if (!r || r.workspaceId !== workspaceId) throw NOT_FOUND();
    if (m.role !== "owner" && r.requester.id !== me.id) throw NOT_FOUND();
    return r;
  };

  // ---- query run simulation ---------------------------------------------
  const emit = (r: QueryRecord) => {
    db.queries.set(r.id, r);
    listeners.get(r.id)?.forEach((l) => l(r));
  };
  const update = (id: string, patch: Partial<QueryRecord>): QueryRecord | undefined => {
    const cur = db.queries.get(id);
    if (!cur) return undefined;
    const next = { ...cur, ...patch };
    emit(next);
    return next;
  };
  const isLive = (id: string, stage?: TraceStage) => {
    const r = db.queries.get(id);
    return r?.status === "in_progress" && (stage === undefined || r.currentStage === stage);
  };
  const finish = (id: string, patch: Partial<QueryRecord>) => {
    const cur = db.queries.get(id);
    if (!cur) return;
    const finishedAt = new Date().toISOString();
    update(id, {
      ...patch,
      finishedAt,
      durationMs: Date.parse(finishedAt) - Date.parse(cur.submittedAt),
    });
  };

  const step = async (id: string, stage: TraceStage, ms: number): Promise<boolean> => {
    await delay(ms);
    if (!isLive(id)) return false;
    update(id, { currentStage: stage });
    return true;
  };

  async function run(id: string, plan: ScenarioPlan | undefined, role: Role) {
    if (!(await step(id, "schema", 700))) return;
    if (!(await step(id, "sql", 900))) return;
    await delay(900);
    if (!isLive(id)) return;

    if (!plan || plan.kind === "not_generated") {
      finish(id, {
        status: "not_generated",
        errorMessage:
          "This demo could not map the question to the sample schema. Nothing was executed. Rephrase it as a complete question, or choose one of the listed examples.",
      });
      return;
    }

    const sql = plan.kind === "fail" ? plan.sql : plan.sql;
    const operation = plan.kind === "read" ? "SELECT" : plan.kind === "write" ? plan.operation : plan.operation;
    update(id, { sql, operation, currentStage: "checked" });

    await delay(700);
    if (!isLive(id)) return;

    if (plan.kind === "fail" && plan.status === "blocked") {
      finish(id, { status: "blocked", errorMessage: plan.message, currentStage: "checked" });
      return;
    }
    if (plan.kind === "write" && role !== "owner") {
      finish(id, {
        status: "denied",
        currentStage: "checked",
        targetTable: plan.targetTable,
        errorMessage: "Your role allows read-only questions. This request would change data, so nothing was executed.",
      });
      return;
    }
    if (plan.kind === "write") {
      const confirmationId = `cf_${id}_${db.seq++}`;
      db.confirmations.set(confirmationId, {
        confirmationId,
        queryId: id,
        workspaceId: db.queries.get(id)?.workspaceId ?? "",
        ownerId: me.id,
        used: false,
      });
      const expiresAt = new Date(Date.now() + plan.ttlMs).toISOString();
      update(id, {
        status: "awaiting_confirmation",
        currentStage: "confirm",
        targetTable: plan.targetTable,
        preview: {
          confirmationId,
          operation: plan.operation,
          targetTable: plan.targetTable,
          affectedCount: plan.affectedCount,
          sampleColumns: plan.sampleColumns,
          sampleRows: plan.sampleRows,
          warnings: plan.warnings,
          isBulk: plan.isBulk,
          expiresAt,
        },
      });
      // Server-side expiry: the record flips to Expired if not confirmed.
      setTimeout(() => {
        const cur = db.queries.get(id);
        const cf = db.confirmations.get(confirmationId);
        if (cur?.status === "awaiting_confirmation" && cf && !cf.used) {
          cf.used = true;
          finish(id, {
            status: "expired",
            errorMessage: "The confirmation window passed before the write was confirmed. Nothing was executed.",
          });
        }
      }, plan.ttlMs);
      return;
    }

    update(id, { currentStage: "ran" });
    await delay(plan.kind === "fail" ? 1600 : 900);
    if (!isLive(id)) return;

    if (plan.kind === "fail") {
      finish(id, {
        status: plan.status,
        currentStage: plan.stage,
        errorMessage: plan.message,
        correlationId: plan.status === "failed" ? `corr_${id.slice(2)}a7` : undefined,
      });
      return;
    }
    finish(id, { status: "succeeded", currentStage: "result", result: plan.result });
  }

  // ---- connection test determinism --------------------------------------
  const evaluateConnection = (input: { host?: string; database?: string; username: string; password: string }): TestConnectionResult => {
    const host = (input.host ?? "").toLowerCase();
    const cat = ((): ConnectionErrorCategory | null => {
      if (["localhost", "127.0.0.1", "169.254.169.254", "0.0.0.0"].includes(host)) return "destination_not_allowed";
      if (host.endsWith(".invalid") || host.includes("unknown")) return "host_not_resolved";
      if (host.includes("unreachable") || host === "10.0.0.99") return "unreachable";
      if (host.includes("slow")) return "timed_out";
      if (host.includes("tls")) return "tls_failure";
      if (input.username === "postgres") return "superuser_refused";
      if (input.password === "wrong") return "authentication_failed";
      if (input.database === "missing") return "database_not_found";
      if (input.username === "limited") return "insufficient_privileges";
      if (input.username.includes("writer")) return "insufficient_privileges";
      return null;
    })();
    return cat
      ? { ok: false, category: cat, message: `${CONNECTION_ERROR_LABEL[cat]}. Simulated test — no database was contacted.` }
      : { ok: true, message: "Simulated test passed — no database was contacted." };
  };

  const conn = (workspaceId: string): ConnectionDetails => {
    const c = db.connections.get(workspaceId);
    if (!c) throw NOT_FOUND();
    return c;
  };

  const lineFor = (workspaceId: string): ConnectionLineData => {
    const m = requireMember(workspaceId);
    const w = toWorkspace(workspaceId);
    const c = conn(workspaceId);
    return {
      workspaceName: w.name,
      databaseLabel: c.database,
      host: m.role === "owner" && c.host ? `${c.host}:${c.port ?? 5432}` : undefined,
      status: c.status,
      accessMode: m.role === "owner" ? "read_confirmed_write" : "read_only",
    };
  };

  const currentRequests = (workspaceId: string) => db.requests.get(workspaceId) ?? [];

  const findKeyWorkspace = (key: string): string | undefined => {
    for (const [ws, inv] of db.invitations) if (inv.key && inv.key === key) return ws;
    return undefined;
  };

  return {
    mode: "mock",
    capabilities: ALL_CAPABILITIES,
    session: { user: me, persona: opts.persona },

    workspaces: {
      async listWorkspaces() {
        await delay(150);
        const mine = db.memberships.get(me.id);
        if (!mine) return [];
        return [...mine.entries()]
          .filter(([, m]) => m.status === "active")
          .map(([wsId]) => toWorkspace(wsId));
      },
      async getWorkspace(id) {
        await delay(120);
        return toWorkspace(id);
      },
      async renameWorkspace(id, name) {
        await delay(300);
        requireOwner(id);
        const w = db.workspaces.find((x) => x.id === id);
        const trimmed = name.trim();
        if (!w) throw NOT_FOUND();
        if (trimmed.length < 2 || trimmed.length > 80) {
          throw new ServiceError("validation", "Check the workspace name.", { fieldErrors: { name: "Use 2 to 80 characters." } });
        }
        w.name = trimmed;
        return toWorkspace(id);
      },
    },

    connection: {
      async getDetails(workspaceId) {
        await delay(150);
        requireOwner(workspaceId);
        return conn(workspaceId);
      },
      async getConnectionLine(workspaceId) {
        await delay(100);
        return lineFor(workspaceId);
      },
      async test(workspaceId, input: ConnectionInput) {
        requireOwner(workspaceId);
        await delay(1200);
        return evaluateConnection(input);
      },
      async save(workspaceId, input) {
        requireOwner(workspaceId);
        await delay(900);
        const res = evaluateConnection(input);
        if (!res.ok) throw new ServiceError("connection_test_failed", res.message);
        const prev = conn(workspaceId);
        const next: ConnectionDetails = {
          ...prev,
          status: "connected",
          host: input.host,
          port: input.port,
          database: input.database,
          username: input.username,
          hasStoredPassword: true,
          lastCheckedAt: new Date().toISOString(),
          lastErrorCategory: undefined,
        };
        db.connections.set(workspaceId, next);
        const w = db.workspaces.find((x) => x.id === workspaceId);
        if (w) w.state = "active";
        return next;
      },
      async retest(workspaceId) {
        requireOwner(workspaceId);
        await delay(1000);
        const c = conn(workspaceId);
        if (c.status === "not_configured") return { ok: false, category: "other", message: "No connection is configured." };
        const next = { ...c, lastCheckedAt: new Date().toISOString() };
        db.connections.set(workspaceId, next);
        return { ok: true, message: "Simulated check passed — no database was contacted." };
      },
      async testReadOnly(workspaceId, input: ReadOnlyCredentialInput) {
        requireOwner(workspaceId);
        await delay(1100);
        const c = conn(workspaceId);
        const res = evaluateConnection({ host: c.host, database: c.database, ...input });
        if (!res.ok && res.category === "insufficient_privileges" && input.username.includes("writer")) {
          return { ok: false, category: "insufficient_privileges", message: "This role holds write privileges, so it cannot be used as the read-only credential. Simulated check." };
        }
        return res;
      },
      async saveReadOnly(workspaceId, input) {
        requireOwner(workspaceId);
        await delay(800);
        const c = conn(workspaceId);
        const res = evaluateConnection({ host: c.host, database: c.database, ...input });
        if (!res.ok) throw new ServiceError("connection_test_failed", res.message);
        // FR-111: adding a read-only credential switches the opt-in off.
        const next = { ...c, readOnlyCredentialConfigured: true, fallbackOptIn: false };
        db.connections.set(workspaceId, next);
        return next;
      },
      async removeReadOnly(workspaceId) {
        requireOwner(workspaceId);
        await delay(500);
        const next = { ...conn(workspaceId), readOnlyCredentialConfigured: false, fallbackOptIn: false };
        db.connections.set(workspaceId, next);
        return next;
      },
      async setFallbackOptIn(workspaceId, enabled) {
        requireOwner(workspaceId);
        await delay(400);
        const c = conn(workspaceId);
        if (enabled && c.readOnlyCredentialConfigured) {
          throw new ServiceError("conflict", "Fallback is only available when no read-only credential is configured.");
        }
        const next = { ...c, fallbackOptIn: enabled };
        db.connections.set(workspaceId, next);
        return next;
      },
    },

    queries: {
      async listExamples(workspaceId) {
        await delay(80);
        requireMember(workspaceId);
        return exampleGroups();
      },
      async submit(workspaceId, question, options) {
        const m = requireMember(workspaceId);
        await delay(350, options?.signal);
        const w = db.workspaces.find((x) => x.id === workspaceId);
        const c = conn(workspaceId);
        if (!w || w.state !== "active" || c.status !== "connected") {
          throw new ServiceError("no_connection", "This workspace has no usable database connection.");
        }
        if (m.role === "regular" && !c.readOnlyCredentialConfigured && !c.fallbackOptIn) {
          throw new ServiceError("queries_not_enabled", "Queries are not yet enabled by the Owner for members.");
        }
        const text = question.trim();
        if (text.length < 3 || text.length > 2000) {
          throw new ServiceError("validation", "The question must be between 3 and 2,000 characters.");
        }
        const id = `q_${db.seq++}`;
        const record: QueryRecord = {
          id,
          requestId: `req_${id}`,
          workspaceId,
          requester: me,
          question: text,
          status: "in_progress",
          currentStage: "asked",
          submittedAt: new Date().toISOString(),
        };
        emit(record);
        const scenario = matchScenario(text);
        void run(id, scenario?.plan, m.role);
        return record;
      },
      async get(workspaceId, queryId) {
        await delay(80);
        return visibleRecord(workspaceId, db.queries.get(queryId));
      },
      async cancel(workspaceId, queryId) {
        const r = visibleRecord(workspaceId, db.queries.get(queryId));
        if (r.requester.id !== me.id) throw FORBIDDEN();
        await delay(300);
        const cur = db.queries.get(queryId);
        if (!cur || cur.status !== "in_progress") {
          // Too late: the true state is returned, never a fake "cancelled".
          return visibleRecord(workspaceId, cur);
        }
        finish(queryId, {
          status: "cancelled",
          errorMessage: "The run was cancelled before any statement executed. Nothing was changed.",
        });
        return visibleRecord(workspaceId, db.queries.get(queryId));
      },
      subscribe(workspaceId, queryId, listener) {
        const set = listeners.get(queryId) ?? new Set();
        const wrapped = (r: QueryRecord) => {
          if (r.workspaceId === workspaceId) listener(r);
        };
        set.add(wrapped);
        listeners.set(queryId, set);
        return () => set.delete(wrapped);
      },
    },

    confirmations: {
      async confirm(workspaceId, confirmationId, ack) {
        requireOwner(workspaceId);
        await delay(400);
        const cf = db.confirmations.get(confirmationId);
        if (!cf || cf.workspaceId !== workspaceId || cf.ownerId !== me.id) throw NOT_FOUND();
        const record = db.queries.get(cf.queryId);
        if (!record || !record.preview) throw NOT_FOUND();
        if (cf.used) {
          throw new ServiceError("confirmation_used", "This confirmation has already been used or has expired. Submit the request again.");
        }
        if (Date.now() >= Date.parse(record.preview.expiresAt)) {
          cf.used = true;
          finish(record.id, {
            status: "expired",
            errorMessage: "The confirmation window passed before the write was confirmed. Nothing was executed.",
          });
          throw new ServiceError("confirmation_expired", "The confirmation expired before it was received. Nothing was executed.");
        }
        if (record.preview.isBulk && ack.typedTableName !== record.preview.targetTable) {
          throw new ServiceError("bulk_ack_required", "Type the target table name exactly to confirm a statement that affects all rows.", {
            fieldErrors: { typedTableName: "The table name does not match." },
          });
        }
        cf.used = true;
        const scenario = matchScenario(record.question);
        const plan = scenario?.plan;
        update(record.id, { status: "in_progress", currentStage: "ran" });

        await delay(1400);
        if (!plan || plan.kind !== "write") {
          finish(record.id, { status: "failed", errorMessage: "The write could not be completed.", correlationId: `corr_${record.id.slice(2)}x` });
        } else if (plan.confirmOutcome === "count_mismatch") {
          finish(record.id, {
            status: "failed",
            currentStage: "ran",
            errorMessage: `The statement would have affected 8 rows, but the preview showed ${plan.affectedCount}. The transaction was rolled back; nothing was changed. Review the data and submit the request again.`,
            correlationId: `corr_${record.id.slice(2)}cm`,
          });
        } else if (plan.confirmOutcome === "outcome_unknown") {
          finish(record.id, {
            status: "outcome_unknown",
            currentStage: "ran",
            errorMessage: "The connection was lost while the transaction was committing. The change may or may not have been applied.",
            correlationId: `corr_${record.id.slice(2)}ou`,
          });
        } else {
          finish(record.id, {
            status: "succeeded",
            currentStage: "result",
            result: {
              statement: plan.operation,
              columns: [
                { name: "operation", dataType: "text" },
                { name: "rows_affected", dataType: "bigint" },
              ],
              rows: [[{ kind: "text", value: plan.operation }, { kind: "number", value: String(plan.affectedCount) }]],
              rowCount: 1,
              truncated: false,
              durationMs: 61,
            },
          });
        }
        return visibleRecord(workspaceId, db.queries.get(record.id));
      },
      async decline(workspaceId, confirmationId) {
        requireOwner(workspaceId);
        await delay(250);
        const cf = db.confirmations.get(confirmationId);
        if (!cf || cf.workspaceId !== workspaceId) throw NOT_FOUND();
        const record = db.queries.get(cf.queryId);
        if (!record) throw NOT_FOUND();
        if (!cf.used && record.status === "awaiting_confirmation") {
          cf.used = true;
          finish(record.id, { status: "cancelled", errorMessage: "You declined the write. Nothing was executed." });
        }
        return visibleRecord(workspaceId, db.queries.get(record.id));
      },
    },

    history: {
      async list(workspaceId, filter: HistoryFilter) {
        const m = requireMember(workspaceId);
        await delay(250);
        const q = filter.search?.trim().toLowerCase();
        const items = [...db.queries.values()]
          .filter((r) => r.workspaceId === workspaceId)
          .filter((r) => m.role === "owner" || r.requester.id === me.id)
          .filter((r) => !q || r.question.toLowerCase().includes(q) || r.id.includes(q))
          .filter((r) => !filter.status || r.status === filter.status)
          .filter((r) => !filter.operation || r.operation === filter.operation)
          .filter((r) => m.role !== "owner" || !filter.requester || r.requester.id === filter.requester)
          .filter((r) => !filter.from || r.submittedAt.slice(0, 10) >= filter.from)
          .filter((r) => !filter.to || r.submittedAt.slice(0, 10) <= filter.to)
          .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
        return { items, total: items.length };
      },
      async get(workspaceId, queryId) {
        await delay(150);
        const r = visibleRecord(workspaceId, db.queries.get(queryId));
        return { ...r, snapshotAt: r.finishedAt };
      },
    },

    members: {
      async listMembers(workspaceId) {
        requireOwner(workspaceId);
        await delay(200);
        const out: Member[] = [];
        for (const inner of db.memberships.values()) {
          const m = inner.get(workspaceId);
          if (m && m.status === "active") out.push(m);
        }
        return out.sort((a, b) => (a.role === "owner" ? -1 : b.role === "owner" ? 1 : a.joinedAt.localeCompare(b.joinedAt)));
      },
      async removeMember(workspaceId, memberId) {
        requireOwner(workspaceId);
        await delay(400);
        for (const inner of db.memberships.values()) {
          const m = inner.get(workspaceId);
          if (m?.id === memberId) {
            if (m.role === "owner") throw new ServiceError("forbidden", "The Owner cannot be removed.");
            inner.set(workspaceId, { ...m, status: "removed" });
            return;
          }
        }
        throw NOT_FOUND();
      },
      async listRequests(workspaceId) {
        requireOwner(workspaceId);
        await delay(200);
        return [...currentRequests(workspaceId)].sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
      },
      async decideRequest(workspaceId, requestId, decision) {
        requireOwner(workspaceId);
        await delay(400);
        const list = currentRequests(workspaceId);
        const idx = list.findIndex((r) => r.id === requestId);
        if (idx === -1) throw NOT_FOUND();
        const req = list[idx];
        if (req.status !== "pending") {
          throw new ServiceError("already_decided", `This request was already ${req.status}.`);
        }
        const decided: AccessRequest = { ...req, status: decision === "approve" ? "approved" : "rejected", decidedAt: new Date().toISOString() };
        list[idx] = decided;
        for (const [key, ar] of db.applicantRequests) {
          if (key.startsWith(`${req.requester.id}:`) && ar.status === "pending") {
            db.applicantRequests.set(key, { ...ar, status: decided.status });
          }
        }
        if (decision === "approve") {
          const inner = db.memberships.get(req.requester.id) ?? new Map();
          inner.set(workspaceId, {
            id: `m_${req.requester.id}`,
            user: req.requester,
            role: "regular",
            status: "active",
            joinedAt: decided.decidedAt ?? new Date().toISOString(),
          });
          db.memberships.set(req.requester.id, inner);
        }
        return decided;
      },
    },

    invitations: {
      async get(workspaceId) {
        requireOwner(workspaceId);
        await delay(120);
        const inv = db.invitations.get(workspaceId);
        return { hasKey: Boolean(inv?.key), createdAt: inv?.createdAt };
      },
      async generate(workspaceId) {
        requireOwner(workspaceId);
        const w = db.workspaces.find((x) => x.id === workspaceId);
        if (w?.state !== "active") {
          throw new ServiceError("workspace_not_active", "Invitations can be generated once the database connection is validated.");
        }
        await delay(500);
        const n = db.seq++;
        const key = `NWD-${(n * 7919).toString(36).toUpperCase().padStart(4, "0").slice(-4)}-${(n * 104729).toString(36).toUpperCase().slice(-4)}-SIM`;
        const createdAt = new Date().toISOString();
        db.invitations.set(workspaceId, { key, createdAt });
        return { key, url: `${window.location.origin}/join/${encodeURIComponent(key)}`, createdAt };
      },
    },

    join: {
      async check(key) {
        await delay(400);
        const ws = findKeyWorkspace(key);
        if (!ws) return { valid: false, status: "none" };
        const ar = db.applicantRequests.get(`${me.id}:${ws}`);
        return { valid: true, status: ar?.status === "none" || !ar ? "none" : ar.status };
      },
      async requestAccess(key, message) {
        await delay(600);
        const ws = findKeyWorkspace(key);
        if (!ws) throw new ServiceError("invalid_invitation", "This invitation is not valid.");
        if (membership(ws)) throw new ServiceError("already_member", "You already have access to this workspace.");
        const existing = db.applicantRequests.get(`${me.id}:${ws}`);
        if (existing?.status === "pending") return existing;
        const requestedAt = new Date().toISOString();
        const mine = { status: "pending" as const, requestedAt };
        db.applicantRequests.set(`${me.id}:${ws}`, mine);
        const list = currentRequests(ws);
        list.push({ id: `ar_${db.seq++}`, requester: me, requestedAt, message: message?.trim() || undefined, status: "pending" });
        db.requests.set(ws, list);
        return mine;
      },
      async myStatus(key) {
        await delay(200);
        const ws = findKeyWorkspace(key);
        // An old key may have been replaced; status is still found by user.
        const entry = ws
          ? db.applicantRequests.get(`${me.id}:${ws}`)
          : [...db.applicantRequests.entries()].find(([k]) => k.startsWith(`${me.id}:`))?.[1];
        return entry ?? { status: "none" };
      },
    },

    settings: {
      async getPreferences() {
        await delay(60);
        return prefs;
      },
      async savePreferences(next) {
        await delay(200);
        prefs = next;
        return prefs;
      },
    },
  };
}

/** Default workspace for each persona when entering the app. */
export const DEFAULT_WORKSPACE_ID = WS_MAIN;
