import { Link } from "react-router-dom";
import type { QueryRecord } from "../../types/domain";
import { usePreferences } from "../../hooks/usePreferences";
import { formatDuration, formatShortTime, queryRef } from "../../utils/format";
import { cn } from "../../utils/cn";
import { StatusMark } from "../ui/StatusMark";

function rowsLabel(r: QueryRecord): string {
  if (!r.result) return "—";
  if (r.result.statement === "SELECT") return r.result.rowCount.toLocaleString("en-GB");
  const affected = r.result.rows[0]?.[1];
  return affected?.kind === "number" ? `${affected.value} aff.` : "—";
}

const th = "border-b border-ink px-3 py-2 text-left font-mono text-micro font-normal tracking-[0.06em] whitespace-nowrap text-ink-3 uppercase";

/** Dense history ledger. Opening a row shows the stored snapshot only. */
export function HistoryTable({ items, showRequester, databaseLabel }: { readonly items: readonly QueryRecord[]; readonly showRequester: boolean; readonly databaseLabel?: string }) {
  const prefs = usePreferences();
  const pad = prefs.tableDensity === "compact" ? "py-1.5" : "py-2.5";
  return (
    <div role="region" aria-label="Query history, scrollable" tabIndex={0} className="relative overflow-x-auto border-y border-ink bg-sheet">
      <table className="w-full min-w-[880px] border-collapse text-compact">
        <caption className="sr-only">Query history, newest first</caption>
        <thead className="bg-well">
          <tr>
            <th scope="col" className={th}>Ref</th>
            <th scope="col" className={cn(th, "w-[38%]")}>Question</th>
            <th scope="col" className={th}>Operation</th>
            <th scope="col" className={th}>Status</th>
            <th scope="col" className={cn(th, "text-right")}>Rows</th>
            <th scope="col" className={cn(th, "text-right")}>Duration</th>
            <th scope="col" className={th}>Submitted</th>
            {showRequester && <th scope="col" className={th}>Requester</th>}
            <th scope="col" className={th}>Connection</th>
          </tr>
        </thead>
        <tbody>
          {items.map((r) => {
            const isWrite = r.operation && r.operation !== "SELECT";
            return (
              <tr key={r.id} className="border-b border-rule last:border-b-0 hover:bg-paper">
                <td className={cn("px-3 font-mono text-micro whitespace-nowrap", pad)}>
                  <Link to={`/history/${r.id}`} className="text-ink underline-offset-2 hover:underline">{queryRef(r.id)}</Link>
                </td>
                <td className={cn("px-3 text-ink", pad)}>
                  <Link to={`/history/${r.id}`} className="line-clamp-2 hover:underline hover:underline-offset-2">{r.question}</Link>
                </td>
                <td className={cn("px-3 font-mono text-micro whitespace-nowrap", pad, isWrite ? "text-write" : "text-ink-2")}>
                  {r.operation ?? "—"}{isWrite && <span className="sr-only"> (changes data)</span>}
                </td>
                <td className={cn("px-3 whitespace-nowrap", pad)}><StatusMark status={r.status} size="sm" /></td>
                <td className={cn("px-3 text-right font-mono text-micro tabular", pad)}>
                  {rowsLabel(r)}
                </td>
                <td className={cn("px-3 text-right font-mono text-micro tabular", pad)}>{r.durationMs !== undefined && r.status !== "awaiting_confirmation" ? formatDuration(r.durationMs) : "—"}</td>
                <td className={cn("px-3 font-mono text-micro whitespace-nowrap text-ink-2", pad)}>
                  <time dateTime={r.submittedAt}>{formatShortTime(r.submittedAt, prefs.timeFormat === "12h")}</time>
                </td>
                {showRequester && <td className={cn("px-3 whitespace-nowrap text-ink-2", pad)}>{r.requester.name}</td>}
                <td className={cn("px-3 font-mono text-micro whitespace-nowrap text-ink-3", pad)}>{databaseLabel ?? "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
