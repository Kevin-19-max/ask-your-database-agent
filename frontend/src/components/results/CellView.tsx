import type { CellValue } from "../../types/domain";
import { cellToText, LONG_VALUE_CHARS } from "../../utils/cells";
import { cn } from "../../utils/cn";

const tag = "inline-block border px-1 font-mono text-micro tracking-[0.06em] uppercase";

/** Renders a database value as text, with distinguishable special values. */
export function CellView({ cell, full = false }: { readonly cell: CellValue; readonly full?: boolean }) {
  switch (cell.kind) {
    case "null":
      return <span className={cn(tag, "border-dashed border-rule-strong text-ink-3 italic")}>null</span>;
    case "empty":
      return (
        <span className={cn(tag, "border-rule text-ink-3")} title="Empty string">
          empty
        </span>
      );
    case "boolean":
      return <span className="font-mono text-compact text-ink">{cell.value ? "true" : "false"}</span>;
    case "number":
      return <span className="font-mono tabular text-ink">{cell.value}</span>;
    case "timestamp":
      return <span className="font-mono tabular text-ink">{cell.value}</span>;
    case "binary":
      return <span className={cn(tag, "border-rule-strong text-ink-2")}>binary · {cell.byteSize.toLocaleString("en-GB")} B</span>;
    case "json":
    case "array": {
      const text = cellToText(cell);
      return (
        <span className="font-mono text-compact text-ink-2">
          <span className="mr-1 text-micro text-ink-3 uppercase">{cell.kind}</span>
          {full || text.length <= LONG_VALUE_CHARS ? text : `${text.slice(0, LONG_VALUE_CHARS)}…`}
        </span>
      );
    }
    case "text": {
      if (cell.value.trim().length === 0) {
        return (
          <span className={cn(tag, "border-rule text-ink-3")} title="Whitespace only">
            whitespace ×{cell.value.length}
          </span>
        );
      }
      const text = full || cell.value.length <= LONG_VALUE_CHARS ? cell.value : `${cell.value.slice(0, LONG_VALUE_CHARS)}…`;
      return <span className={cn(full && "whitespace-pre-wrap")}>{text}</span>;
    }
  }
}
