import { useServices } from "../../services/context";
import type { ReactNode } from "react";
import type { QueryRecord } from "../../types/domain";
import { cn } from "../../utils/cn";
import { Glyph } from "../ui/StatusMark";

interface Copy {
  readonly title: string;
  readonly next: string;
  readonly tone: "write" | "warn" | "neutral";
}

const COPY: Partial<Record<QueryRecord["status"], Copy>> = {
  not_generated: {
    title: "No SQL was generated",
    next: "Rephrase it as one complete question that names the data, dates and filters you need.",
    tone: "neutral",
  },
  blocked: {
    title: "Blocked by validation",
    next: "Ask for the information in a different way. The application only runs single SELECT, INSERT, UPDATE or DELETE statements.",
    tone: "write",
  },
  denied: {
    title: "Denied — your access is read-only",
    next: "Ask the workspace Owner to make this change, or ask a question that only reads data.",
    tone: "write",
  },
  failed: {
    title: "The run failed",
    next: "No change was committed. Review the message, then submit a new question if needed.",
    tone: "write",
  },
  timed_out: {
    title: "Timed out",
    next: "Narrow the question — fewer rows, a shorter date range or a specific filter — and submit it again.",
    tone: "warn",
  },
  cancelled: {
    title: "Cancelled",
    next: "Nothing was executed. You can submit a new question at any time.",
    tone: "neutral",
  },
  expired: {
    title: "Confirmation expired",
    next: "Nothing was executed. Submit the request again to get a fresh preview.",
    tone: "neutral",
  },
};

/** Terminal outcome explanation (fixed copy plus the service's safe message). */
export function OutcomeNotice({ record, actions }: { readonly record: QueryRecord; readonly actions?: ReactNode }) {
  const { writes } = useServices().capabilities;
  if (record.status === "outcome_unknown") {
    return (
      <section role="alert" aria-labelledby="ou-title" className="flex">
        <div aria-hidden="true" className="w-3 shrink-0 bg-warn" />
        <div className="min-w-0 flex-1 border-y-2 border-r-2 border-warn bg-warn-tint/60 px-5 py-5">
          <div className="flex items-center gap-2 font-mono text-compact font-semibold tracking-[0.1em] text-warn uppercase">
            <Glyph glyph="question" className="size-4" />
            <span id="ou-title">Outcome unknown</span>
          </div>
          <p className="mt-3 max-w-2xl font-serif text-panel text-ink">The change may or may not have been applied.</p>
          {record.errorMessage && <p className="mt-2 max-w-2xl text-body text-ink-2">{record.errorMessage}</p>}
          <div className="mt-4 border-t border-warn/40 pt-3">
            <p className="micro text-warn">Before taking any further action</p>
            <ol className="mt-1 list-decimal pl-5 text-body text-ink">
              <li>Inspect the affected data{record.targetTable ? <> in <code className="font-mono text-compact">{record.targetTable}</code></> : null} directly to see whether the change was applied.</li>
              <li>Only then decide whether a new request is needed.</li>
            </ol>
            <p className="mt-2 text-compact text-ink-2">This write will not be retried automatically, and no retry is offered here.</p>
          </div>
          {record.correlationId && <p className="micro mt-3 text-ink-3">Correlation ID {record.correlationId}</p>}
          {actions && <div className="mt-4 flex flex-wrap gap-2">{actions}</div>}
        </div>
      </section>
    );
  }

  const copy = COPY[record.status];
  if (!copy) return null;
  const beforeExecution = !writes && !record.executionStartedAt;
  const title = beforeExecution && record.status === "failed" ? "The question could not run" : copy.title;
  const next = beforeExecution && record.status === "failed"
    ? "Check the service configuration or availability before trying again."
    : beforeExecution ? "Ask a read-only question naming the data and filters you need." : copy.next;
  return (
    <section
      role={record.status === "cancelled" ? "status" : "alert"}
      className={cn(
        "border-l-4 bg-sheet px-5 py-4",
        copy.tone === "write" ? "border-write" : copy.tone === "warn" ? "border-warn" : "border-ink-2",
      )}
    >
      <h2 className={cn("font-serif text-panel", copy.tone === "write" ? "text-write" : "text-ink")}>{title}</h2>
      {record.errorMessage && <p className="mt-1 max-w-2xl text-body text-ink">{record.errorMessage}</p>}
      <p className="mt-2 max-w-2xl text-compact text-ink-2">
        <span className="micro mr-2 text-ink-3">Next</span>
        {next}
      </p>
      {record.correlationId && <p className="micro mt-2 text-ink-3">Correlation ID {record.correlationId}</p>}
      {actions && <div className="mt-4 flex flex-wrap gap-2">{actions}</div>}
    </section>
  );
}
