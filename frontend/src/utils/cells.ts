import type { CellValue } from "../types/domain";

/** Plain-text representation used for search, sorting and clipboard. */
export function cellToText(cell: CellValue): string {
  switch (cell.kind) {
    case "null":
      return "NULL";
    case "empty":
      return "";
    case "text":
    case "number":
    case "timestamp":
    case "json":
      return cell.value;
    case "boolean":
      return cell.value ? "true" : "false";
    case "array":
      return `{${cell.items.map(cellToText).join(",")}}`;
    case "binary":
      return `\\x binary (${cell.byteSize} bytes)`;
  }
}

export function isNumericCell(cell: CellValue): boolean {
  return cell.kind === "number";
}

export const LONG_VALUE_CHARS = 72;

export function isLongCell(cell: CellValue): boolean {
  return (cell.kind === "text" || cell.kind === "json" || cell.kind === "array") && cellToText(cell).length > LONG_VALUE_CHARS;
}

/**
 * Type-aware comparison for sorting. Numbers compare numerically via BigInt/
 * Number without losing precision on large values; everything else compares
 * as text.
 */
export function compareCells(a: CellValue, b: CellValue, dir: 1 | -1): number {
  const nullRank = (c: CellValue) => (c.kind === "null" ? -1 : 0);
  if (nullRank(a) !== nullRank(b)) return (nullRank(a) - nullRank(b)) * dir;
  if (a.kind === "number" && b.kind === "number") {
    const cmp = compareNumericStrings(a.value, b.value);
    return cmp * dir;
  }
  if (a.kind === "boolean" && b.kind === "boolean") {
    return (Number(a.value) - Number(b.value)) * dir;
  }
  return cellToText(a).localeCompare(cellToText(b)) * dir;
}

function compareNumericStrings(a: string, b: string): number {
  // Integer fast path via BigInt keeps precision beyond Number.MAX_SAFE_INTEGER.
  const intRe = /^-?\d+$/;
  if (intRe.test(a) && intRe.test(b)) {
    const ai = BigInt(a);
    const bi = BigInt(b);
    return ai < bi ? -1 : ai > bi ? 1 : 0;
  }
  const an = Number(a);
  const bn = Number(b);
  if (Number.isNaN(an) || Number.isNaN(bn)) return a.localeCompare(b);
  return an < bn ? -1 : an > bn ? 1 : 0;
}
