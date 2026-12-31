import type { QueryRecord } from "../../types/domain";
import { cn } from "../../utils/cn";
import { deriveTrace, type StageState } from "./traceModel";

const SR_STATE: Record<StageState, string> = {
  waiting: "waiting",
  current: "in progress",
  done: "completed",
  stopped: "stopped",
  skipped: "not required",
  unknown: "outcome unknown",
};

function StageMark({ state }: { readonly state: StageState }) {
  return (
    <svg viewBox="0 0 16 16" className="size-4 shrink-0" aria-hidden="true" focusable="false">
      {state === "waiting" && <rect x="2" y="2" width="12" height="12" fill="var(--color-sheet)" stroke="var(--color-rule-strong)" strokeWidth="1.5" />}
      {state === "current" && (
        <rect x="1.5" y="1.5" width="13" height="13" fill="var(--color-signal)" stroke="var(--color-ink)" strokeWidth="2" className="animate-pulse-signal" />
      )}
      {state === "done" && <rect x="1.5" y="1.5" width="13" height="13" fill="var(--color-ink)" />}
      {state === "stopped" && (
        <>
          <rect x="2" y="2" width="12" height="12" fill="var(--color-sheet)" stroke="var(--color-write)" strokeWidth="2" />
          <path d="M5 5 L11 11 M11 5 L5 11" stroke="var(--color-write)" strokeWidth="2" />
        </>
      )}
      {state === "skipped" && (
        <>
          <rect x="2" y="2" width="12" height="12" fill="none" stroke="var(--color-rule-strong)" strokeWidth="1" strokeDasharray="2 2" />
          <path d="M5 8 L11 8" stroke="var(--color-rule-strong)" strokeWidth="1.5" />
        </>
      )}
      {state === "unknown" && (
        <>
          <rect x="1.5" y="1.5" width="13" height="13" fill="var(--color-warn)" />
          <text x="8" y="12" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--color-sheet)" fontFamily="var(--font-mono)">?</text>
        </>
      )}
    </svg>
  );
}

/**
 * Query Trace Rail: vertical beside the sheet on wide screens, horizontal
 * strip on narrow screens. Reflects only service-reported progress.
 */
export function QueryTraceRail({ record, className, readOnly }: { readonly readOnly?: boolean; readonly record: QueryRecord; readonly className?: string }) {
  const { stages: allStages, indeterminate } = deriveTrace(record);
  // Older records do not say whether schema retrieval ran. Do not invent that milestone.
  const stages = readOnly ? allStages.filter((stage) =>
    stage.id !== "confirm" && (stage.id !== "schema" || record.currentStage === "schema"),
  ) : allStages;
  return (
    <div className={cn("relative", className)}>
      <div className="micro mb-3 hidden text-ink-3 lg:block">Trace</div>
      <ol aria-label="Query trace" className="relative flex overflow-x-auto lg:flex-col lg:overflow-visible">
        {stages.map((s, i) => {
          const last = i === stages.length - 1;
          return (
            <li
              key={s.id}
              className={cn(
                "relative flex min-w-[96px] flex-1 flex-col gap-1.5 pr-3 lg:min-w-0 lg:flex-row lg:items-start lg:gap-3 lg:pr-0 lg:pb-5",
                last && "lg:pb-0",
              )}
              aria-current={s.state === "current" ? "step" : undefined}
            >
              {/* connector */}
              {!last && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute top-2 left-4 h-px w-[calc(100%-16px)] lg:top-4 lg:left-[7.5px] lg:h-[calc(100%-16px)] lg:w-px",
                    s.state === "done" || s.state === "skipped" ? "bg-ink" : "bg-rule",
                  )}
                />
              )}
              <span className="relative z-10 bg-paper lg:py-0">
                <StageMark state={s.state} />
              </span>
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="flex items-baseline gap-1.5">
                  <span className="font-mono text-micro text-ink-3">{String(i + 1).padStart(2, "0")}</span>
                  <span
                    className={cn(
                      "text-compact",
                      s.state === "waiting" || s.state === "skipped" ? "text-ink-3" : "font-medium text-ink",
                      s.state === "stopped" && "text-write",
                    )}
                  >
                    {s.label}
                  </span>
                </span>
                {s.note && (
                  <span
                    className={cn(
                      "font-mono text-micro tracking-[0.04em] uppercase",
                      s.state === "stopped" ? "text-write" : s.state === "unknown" ? "font-semibold text-warn" : "text-ink-3",
                    )}
                  >
                    {s.note}
                  </span>
                )}
                <span className="sr-only">: {SR_STATE[s.state]}</span>
              </span>
            </li>
          );
        })}
      </ol>
      {indeterminate && (
        <div className="mt-3 flex flex-col gap-1" role="status">
          <span className="micro text-ink-3">In progress · stage not reported</span>
          <span className="relative block h-0.5 overflow-hidden bg-rule" aria-hidden="true">
            <span className="absolute inset-y-0 left-0 w-1/3 animate-indeterminate bg-ink" />
          </span>
        </div>
      )}
    </div>
  );
}
