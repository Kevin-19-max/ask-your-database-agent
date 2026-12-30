import type { QueryStatus } from "../../types/domain";
import { QUERY_STATUS_LABEL } from "../../utils/constants";
import { cn } from "../../utils/cn";

type Glyph = "solid" | "signal" | "half" | "cross" | "slash" | "question" | "hollow";

const MAP: Record<QueryStatus, { glyph: Glyph; tone: string }> = {
  succeeded: { glyph: "solid", tone: "text-ok" },
  in_progress: { glyph: "signal", tone: "text-ink" },
  awaiting_confirmation: { glyph: "half", tone: "text-warn" },
  not_generated: { glyph: "cross", tone: "text-ink-2" },
  blocked: { glyph: "cross", tone: "text-write" },
  denied: { glyph: "cross", tone: "text-write" },
  failed: { glyph: "cross", tone: "text-write" },
  timed_out: { glyph: "cross", tone: "text-warn" },
  cancelled: { glyph: "slash", tone: "text-ink-3" },
  expired: { glyph: "slash", tone: "text-ink-3" },
  outcome_unknown: { glyph: "question", tone: "text-warn" },
};

export function Glyph({ glyph, className }: { readonly glyph: Glyph; readonly className?: string }) {
  return (
    <svg viewBox="0 0 12 12" className={cn("size-3 shrink-0", className)} aria-hidden="true" focusable="false">
      {glyph === "solid" && <rect x="1" y="1" width="10" height="10" fill="currentColor" />}
      {glyph === "hollow" && <rect x="1.5" y="1.5" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="1.5" />}
      {glyph === "signal" && (
        <rect x="1" y="1" width="10" height="10" fill="var(--color-signal)" stroke="var(--color-ink)" strokeWidth="1.5" className="animate-pulse-signal" />
      )}
      {glyph === "half" && (
        <>
          <rect x="1.5" y="1.5" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <rect x="1.5" y="6" width="9" height="4.5" fill="currentColor" />
        </>
      )}
      {glyph === "cross" && (
        <>
          <rect x="1.5" y="1.5" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M3.5 3.5 L8.5 8.5 M8.5 3.5 L3.5 8.5" stroke="currentColor" strokeWidth="1.5" />
        </>
      )}
      {glyph === "slash" && (
        <>
          <rect x="1.5" y="1.5" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M3.5 8.5 L8.5 3.5" stroke="currentColor" strokeWidth="1.5" />
        </>
      )}
      {glyph === "question" && (
        <>
          <rect x="1" y="1" width="10" height="10" fill="currentColor" />
          <text x="6" y="9.2" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--color-sheet)" fontFamily="var(--font-mono)">?</text>
        </>
      )}
    </svg>
  );
}

/** Status shown as mark + text label; never colour alone. */
export function StatusMark({ status, className, size = "md" }: { readonly status: QueryStatus; readonly className?: string; readonly size?: "sm" | "md" }) {
  const m = MAP[status];
  return (
    <span className={cn("inline-flex items-center gap-1.5 font-mono uppercase", size === "sm" ? "text-micro tracking-[0.06em]" : "text-micro tracking-[0.08em]", m.tone, className)}>
      <Glyph glyph={m.glyph} />
      <span className={cn(status === "outcome_unknown" && "font-semibold")}>{QUERY_STATUS_LABEL[status]}</span>
    </span>
  );
}
