import { describe, expect, it } from "vitest";
import type { QueryRecord } from "../../types/domain";
import { deriveTrace } from "./traceModel";

const base: QueryRecord = {
  id: "q_1",
  requestId: "r",
  workspaceId: "ws",
  requester: { id: "u", name: "U", email: "u@x" },
  question: "q",
  status: "in_progress",
  submittedAt: "2026-12-29T10:00:00Z",
};
const states = (r: QueryRecord) => deriveTrace(r).stages.map((s) => s.state);

describe("deriveTrace", () => {
  it("shows an honest indeterminate state when no stage is reported", () => {
    const t = deriveTrace(base);
    expect(t.indeterminate).toBe(true);
    expect(t.stages.map((s) => s.state)).toEqual(["done", "waiting", "waiting", "waiting", "waiting", "waiting", "waiting"]);
  });

  it("never marks stages after the reported one as complete", () => {
    expect(states({ ...base, currentStage: "sql" })).toEqual(["done", "done", "current", "waiting", "waiting", "waiting", "waiting"]);
  });

  it("stops at Checked for a denied write", () => {
    expect(states({ ...base, status: "denied", operation: "DELETE", currentStage: "checked" }))
      .toEqual(["done", "done", "done", "stopped", "waiting", "waiting", "waiting"]);
  });

  it("marks Confirm as current while awaiting confirmation", () => {
    expect(states({ ...base, status: "awaiting_confirmation", operation: "UPDATE", currentStage: "confirm" }))
      .toEqual(["done", "done", "done", "done", "current", "waiting", "waiting"]);
  });

  it("skips Confirm for a successful read", () => {
    expect(states({ ...base, status: "succeeded", operation: "SELECT", currentStage: "result" }))
      .toEqual(["done", "done", "done", "done", "skipped", "done", "done"]);
  });

  it("shows Outcome Unknown at Ran, not success", () => {
    expect(states({ ...base, status: "outcome_unknown", operation: "DELETE", currentStage: "ran" }))
      .toEqual(["done", "done", "done", "done", "done", "unknown", "waiting"]);
  });
});
