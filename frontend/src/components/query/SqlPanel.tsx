import { useId, useMemo, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { SqlOperation } from "../../types/domain";
import { tokenizeSql, type SqlTokenKind } from "../../utils/sqlTokenize";
import { cn } from "../../utils/cn";
import { CopyButton } from "../ui/misc";

const TOKEN_CLS: Record<SqlTokenKind, string> = {
  keyword: "text-code-kw",
  identifier: "text-code-id",
  string: "text-code-str",
  number: "text-code-num",
  comment: "text-code-muted italic",
  operator: "text-code-muted",
  punctuation: "text-code-muted",
  whitespace: "",
};

const COLLAPSED_LINES = 4;

/**
 * Read-only SQL instrument. Renders tokens as React text nodes — never HTML —
 * and never infers permissions from the statement.
 */
export function SqlPanel({
  sql,
  operation,
  collapsible = false,
  caption,
}: {
  readonly sql: string;
  readonly operation?: SqlOperation;
  readonly collapsible?: boolean;
  readonly caption?: string;
}) {
  const regionId = useId();
  const lines = useMemo(() => {
    const out: Array<Array<{ kind: SqlTokenKind; text: string }>> = [[]];
    for (const t of tokenizeSql(sql)) {
      const parts = t.text.split("\n");
      parts.forEach((p, i) => {
        if (i > 0) out.push([]);
        if (p) out[out.length - 1].push({ kind: t.kind, text: p });
      });
    }
    return out;
  }, [sql]);
  const canCollapse = collapsible && lines.length > COLLAPSED_LINES;
  const [expanded, setExpanded] = useState(!collapsible);
  const shown = canCollapse && !expanded ? lines.slice(0, COLLAPSED_LINES) : lines;
  const isWrite = operation && operation !== "SELECT";

  return (
    <figure className={cn("border bg-code text-code-text", isWrite ? "border-write" : "border-ink")}>
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-b border-code-2 px-3 py-1.5">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-micro tracking-[0.08em] uppercase">
          <span className="text-code-muted">{caption ?? "Generated SQL"}</span>
          {operation && (
            <span className={cn("px-1.5 py-px", isWrite ? "bg-write text-white" : "bg-code-kw text-ink")}>{operation}</span>
          )}
          <span className="text-code-muted">{lines.length} {lines.length === 1 ? "line" : "lines"} · read-only</span>
        </span>
        <span className="flex flex-wrap items-center gap-1">
          <CopyButton value={sql} label="Copy SQL" tone="dark" />
          {canCollapse && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              aria-controls={regionId}
              className="inline-flex h-8 items-center gap-1.5 rounded-ctl px-2.5 font-mono text-micro tracking-[0.06em] text-code-muted uppercase hover:bg-code-2 hover:text-code-text"
            >
              {expanded ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
              {expanded ? "Collapse" : `Show all ${lines.length} lines`}
            </button>
          )}
        </span>
      </figcaption>
      <div id={regionId} className="relative overflow-x-auto">
        <pre className="py-3 font-mono text-compact leading-6" aria-label="SQL statement" tabIndex={0}>
          <code className="table min-w-full">
            {shown.map((line, i) => (
              <span key={i} className="table-row">
                <span aria-hidden="true" className="table-cell w-10 pr-3 pl-3 text-right text-code-muted select-none">
                  {i + 1}
                </span>
                <span className="table-cell pr-4 whitespace-pre">
                  {line.length === 0 ? " " : line.map((t, j) => <span key={j} className={TOKEN_CLS[t.kind]}>{t.text}</span>)}
                </span>
              </span>
            ))}
          </code>
        </pre>
        {canCollapse && !expanded && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-b from-transparent to-code" />
        )}
      </div>
    </figure>
  );
}
