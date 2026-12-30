import { Link } from "react-router-dom";
import type { QueryRecord } from "../../types/domain";
import { usePreferences } from "../../hooks/usePreferences";
import { formatDuration, formatShortTime, queryRef } from "../../utils/format";
import { StatusMark } from "../ui/StatusMark";

/** Compact recent-activity ledger (no cards). */
export function RecentLedger({ items }: { readonly items: readonly QueryRecord[] }) {
  const prefs = usePreferences();
  return (
    <ol className="flex flex-col">
      {items.map((r) => (
        <li key={r.id} className="border-b border-rule last:border-b-0">
          <Link to={`/history/${r.id}`} className="group flex flex-col gap-1 py-3 hover:bg-sheet focus-visible:bg-sheet">
            <span className="flex items-center justify-between gap-3 font-mono text-micro text-ink-3 uppercase">
              <span className="text-ink">{queryRef(r.id)}</span>
              <span>{formatShortTime(r.submittedAt, prefs.timeFormat === "12h")}</span>
            </span>
            <span className="line-clamp-2 text-compact text-ink group-hover:underline group-hover:underline-offset-2">{r.question}</span>
            <span className="flex items-center justify-between gap-3">
              <StatusMark status={r.status} size="sm" />
              {r.durationMs !== undefined && r.status !== "awaiting_confirmation" && (
                <span className="font-mono text-micro text-ink-3 tabular">{formatDuration(r.durationMs)}</span>
              )}
            </span>
          </Link>
        </li>
      ))}
    </ol>
  );
}
