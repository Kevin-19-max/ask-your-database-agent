import { afterEach, describe, expect, it, vi } from "vitest";
import { createMockDb } from "./mockDb";
import { createMockServices } from "./mockServices";
import type { QueryRecord } from "../../types/domain";
import { isServiceError } from "../contracts/errors";

const WS = "ws_northwind";

function setup() {
  const db = createMockDb();
  return {
    db,
    owner: createMockServices({ persona: "owner", latencyScale: 0, db }),
    regular: createMockServices({ persona: "regular", latencyScale: 0, db }),
    applicant: createMockServices({ persona: "applicant", latencyScale: 0, db }),
  };
}

/** Submit and wait until the run leaves In Progress. */
async function runToRest(s: ReturnType<typeof createMockServices>, question: string): Promise<QueryRecord> {
  const accepted = await s.queries.submit(WS, question);
  return vi.waitFor(async () => {
    const r = await s.queries.get(WS, accepted.id);
    if (r.status === "in_progress") throw new Error("still running");
    return r;
  });
}

afterEach(() => vi.restoreAllMocks());

describe("mock query service", () => {
  it("returns Not Generated for an unrecognised question, with no SQL or result", async () => {
    const { owner } = setup();
    const r = await runToRest(owner, "What is the airspeed velocity of an unladen swallow?");
    expect(r.status).toBe("not_generated");
    expect(r.sql).toBeUndefined();
    expect(r.result).toBeUndefined();
  });

  it("denies a Regular User write and creates no confirmation", async () => {
    const { regular, db } = setup();
    const r = await runToRest(regular, "Delete the customer with ID RATTC who has closed their account.");
    expect(r.status).toBe("denied");
    expect(r.preview).toBeUndefined();
    expect(db.confirmations.size).toBe(0);
  });

  it("holds an Owner write at Awaiting Confirmation without executing", async () => {
    const { owner } = setup();
    const r = await runToRest(owner, "Delete the customer with ID RATTC who has closed their account.");
    expect(r.status).toBe("awaiting_confirmation");
    expect(r.result).toBeUndefined();
    expect(r.preview?.confirmationId).toBeTruthy();
  });

  it("refuses to confirm a bulk write without the typed table name", async () => {
    const { owner } = setup();
    const r = await runToRest(owner, "Delete every row in the audit staging table.");
    expect(r.preview?.isBulk).toBe(true);
    const id = r.preview?.confirmationId ?? "";
    await expect(owner.confirmations.confirm(WS, id, {})).rejects.toMatchObject({ code: "bulk_ack_required" });
    await expect(owner.confirmations.confirm(WS, id, { typedTableName: "audit" })).rejects.toMatchObject({ code: "bulk_ack_required" });
    const done = await owner.confirmations.confirm(WS, id, { typedTableName: "audit_staging" });
    expect(done.status).toBe("succeeded");
  });

  it("expires a confirmation after its window and executes nothing", async () => {
    const { owner } = setup();
    const r = await runToRest(owner, "Delete the customer with ID RATTC who has closed their account.");
    const expiresAt = Date.parse(r.preview?.expiresAt ?? "");
    vi.spyOn(Date, "now").mockReturnValue(expiresAt + 1);
    await expect(owner.confirmations.confirm(WS, r.preview?.confirmationId ?? "", {})).rejects.toMatchObject({ code: "confirmation_expired" });
    vi.restoreAllMocks();
    const after = await owner.queries.get(WS, r.id);
    expect(after.status).toBe("expired");
    expect(after.result).toBeUndefined();
  });

  it("makes a confirmation single-use", async () => {
    const { owner } = setup();
    const r = await runToRest(owner, "Add a new supplier called Cascade Roasters in Portland, USA.");
    const id = r.preview?.confirmationId ?? "";
    await owner.confirmations.confirm(WS, id, {});
    await expect(owner.confirmations.confirm(WS, id, {})).rejects.toMatchObject({ code: "confirmation_used" });
  });

  it("rolls back and reports failure when the executed count differs from the preview", async () => {
    const { owner } = setup();
    const r = await runToRest(owner, "Delete the draft invoices created yesterday.");
    const done = await owner.confirmations.confirm(WS, r.preview?.confirmationId ?? "", {});
    expect(done.status).toBe("failed");
    expect(done.errorMessage).toMatch(/rolled back/i);
    expect(done.result).toBeUndefined();
  });

  it("reports Outcome Unknown for an uncertain commit and never retries", async () => {
    const { owner, db } = setup();
    const r = await runToRest(owner, "Archive last quarter's telemetry into the warehouse table.");
    const confirmSpy = vi.spyOn(owner.confirmations, "confirm");
    const done = await owner.confirmations.confirm(WS, r.preview?.confirmationId ?? "", {});
    expect(done.status).toBe("outcome_unknown");
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(db.confirmations.get(r.preview?.confirmationId ?? "")?.used).toBe(true);
  });
});

describe("mock history and access isolation", () => {
  it("lists only a Regular User's own records", async () => {
    const { regular } = setup();
    const page = await regular.history.list(WS, {});
    expect(page.items.length).toBeGreaterThan(0);
    expect(page.items.every((r) => r.requester.id === "u_regular")).toBe(true);
  });

  it("does not return another user's record to a Regular User by ID", async () => {
    const { regular } = setup();
    // q_1041 belongs to the Owner.
    const err = await regular.history.get(WS, "q_1041").catch((e: unknown) => e);
    expect(isServiceError(err) && err.code).toBe("not_found");
  });

  it("refuses Owner-only data to a Regular User", async () => {
    const { regular } = setup();
    await expect(regular.members.listMembers(WS)).rejects.toMatchObject({ code: "forbidden" });
    await expect(regular.connection.getDetails(WS)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("gives an applicant no workspace data", async () => {
    const { applicant } = setup();
    expect(await applicant.workspaces.listWorkspaces()).toEqual([]);
    await expect(applicant.history.list(WS, {})).rejects.toMatchObject({ code: "not_found" });
  });

  it("hides the host from members on the connection line", async () => {
    const { owner, regular } = setup();
    expect((await owner.connection.getConnectionLine(WS)).host).toBeTruthy();
    expect((await regular.connection.getConnectionLine(WS)).host).toBeUndefined();
  });

  it("invalidates the old invitation key when a new one is generated", async () => {
    const { owner, applicant } = setup();
    expect((await applicant.join.check("NWD-7K4P-9Q2X-DEMO")).valid).toBe(true);
    await owner.invitations.generate(WS);
    expect(await applicant.join.check("NWD-7K4P-9Q2X-DEMO")).toEqual({ valid: false, status: "none" });
  });
});
