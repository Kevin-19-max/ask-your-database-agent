import { describe, expect, it } from "vitest";
import { compareCells } from "./cells";
import type { CellValue } from "../types/domain";

const n = (value: string): CellValue => ({ kind: "number", value });

describe("compareCells", () => {
  it("orders large integers beyond Number precision correctly", () => {
    // These two are equal as JavaScript numbers.
    expect(compareCells(n("9007199254740993"), n("9007199254740992"), 1)).toBe(1);
  });

  it("sorts NULL before values ascending", () => {
    expect(compareCells({ kind: "null" }, n("1"), 1)).toBeLessThan(0);
  });
});
