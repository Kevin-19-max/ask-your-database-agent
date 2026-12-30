import type { QueryRecord, TraceStage } from "../../types/domain";
import { TRACE_STAGES } from "../../utils/constants";

export type StageState = "waiting" | "current" | "done" | "stopped" | "skipped" | "unknown";

export interface StageView {
  readonly id: TraceStage;
  readonly index: string;
  readonly label: string;
  readonly state: StageState;
  readonly note?: string;
}

const ORDER: readonly TraceStage[] = TRACE_STAGES.map((s) => s.id);
const idx = (s: TraceStage | undefined) => (s ? ORDER.indexOf(s) : -1);

const STOP_NOTE: Partial<Record<QueryRecord["status"], string>> = {
  not_generated: "Not generated",
  blocked: "Blocked",
  denied: "Denied",
  failed: "Failed",
  timed_out: "Timed out",
  cancelled: "Cancelled",
  expired: "Expired",
};

/**
 * Derive rail state strictly from the service-reported record. No stage is
 * marked complete unless the service has reported reaching a later stage or
 * a terminal success. Without a reported stage, an in-progress run shows only
 * "Asked" as complete and the rest as waiting (indeterminate).
 */
export function deriveTrace(r: QueryRecord): { stages: StageView[]; indeterminate: boolean } {
  const isRead = r.operation === "SELECT";
  const reached = idx(r.currentStage);
  const confirmIdx = idx("confirm");
  const indeterminate = r.status === "in_progress" && reached < 0;

  const stages = TRACE_STAGES.map((s, i): StageView => {
    const base = { id: s.id, index: String(i + 1).padStart(2, "0"), label: s.label };
    const skipConfirm = i === confirmIdx && isRead;

    switch (r.status) {
      case "in_progress": {
        if (indeterminate) return { ...base, state: i === 0 ? "done" : "waiting" };
        if (skipConfirm && reached > idx("checked")) return { ...base, state: "skipped", note: "Not needed" };
        if (i < reached) return { ...base, state: "done" };
        if (i === reached) return { ...base, state: "current", note: i === idx("ran") ? "Running" : "Working" };
        return { ...base, state: "waiting" };
      }
      case "awaiting_confirmation": {
        if (i < confirmIdx) return { ...base, state: "done" };
        if (i === confirmIdx) return { ...base, state: "current", note: "Awaiting you" };
        return { ...base, state: "waiting" };
      }
      case "succeeded": {
        if (skipConfirm) return { ...base, state: "skipped", note: "Not needed" };
        if (s.id === "confirm") return { ...base, state: "done", note: "Confirmed" };
        if (s.id === "result" && r.result) {
          const n = r.result.statement === "SELECT" ? `${r.result.rowCount} rows` : "Recorded";
          return { ...base, state: "done", note: n };
        }
        return { ...base, state: "done" };
      }
      case "outcome_unknown": {
        const stop = reached >= 0 ? reached : idx("ran");
        if (i < stop) return { ...base, state: "done", note: s.id === "confirm" ? "Confirmed" : undefined };
        if (i === stop) return { ...base, state: "unknown", note: "Unknown" };
        return { ...base, state: "waiting" };
      }
      default: {
        // Terminal stop states: complete up to the stop point, crossed there.
        let stop = reached >= 0 ? reached : 0;
        if (r.status === "expired" || (r.status === "cancelled" && r.preview)) stop = Math.max(stop, confirmIdx);
        if (skipConfirm && stop > confirmIdx) return { ...base, state: "skipped", note: "Not needed" };
        if (i < stop) return { ...base, state: "done", note: s.id === "confirm" ? "Confirmed" : undefined };
        if (i === stop) return { ...base, state: "stopped", note: STOP_NOTE[r.status] };
        return { ...base, state: "waiting" };
      }
    }
  });

  return { stages, indeterminate };
}
