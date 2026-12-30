import { describe, expect, it } from "vitest";
import { SCENARIOS, matchScenario } from "./scenarios";

describe("mock scenario fixtures", () => {
  it("routes every example question to its own scenario", () => {
    for (const s of SCENARIOS) expect(matchScenario(s.example)?.id, s.example).toBe(s.id);
  });

  it("keeps read results internally consistent", () => {
    for (const s of SCENARIOS) {
      if (s.plan.kind !== "read") continue;
      const r = s.plan.result;
      expect(r.rowCount, s.id).toBe(r.rows.length);
      for (const row of r.rows) expect(row.length, s.id).toBe(r.columns.length);
      expect(s.plan.sql.trim().toUpperCase().startsWith("SELECT"), s.id).toBe(true);
    }
  });

  it("keeps write previews internally consistent", () => {
    for (const s of SCENARIOS) {
      if (s.plan.kind !== "write") continue;
      expect(s.plan.sql.toUpperCase().startsWith(s.plan.operation), s.id).toBe(true);
      expect(s.plan.sql, s.id).toContain(s.plan.targetTable);
      for (const row of s.plan.sampleRows) expect(row.length, s.id).toBe(s.plan.sampleColumns.length);
      expect(s.plan.sampleRows.length, s.id).toBeLessThanOrEqual(Math.min(20, s.plan.affectedCount));
    }
  });
});
