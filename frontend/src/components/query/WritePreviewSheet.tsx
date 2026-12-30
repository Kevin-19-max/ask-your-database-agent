import { useState } from "react";
import type { WritePreview } from "../../types/domain";
import { useDeclineWrite } from "../../hooks/useQueryRun";
import { useNow } from "../../hooks/useNow";
import { errorMessage } from "../../services/contracts/errors";
import { formatCountdown } from "../../utils/format";
import { cn } from "../../utils/cn";
import { Button } from "../ui/Button";
import { Notice } from "../ui/Feedback";
import { CellView } from "../results/CellView";
import { WriteConfirmationDialog } from "./WriteConfirmationDialog";

/** Owner-only preview of a pending write. Nothing has executed. */
export function WritePreviewSheet({ preview, databaseLabel }: { readonly preview: WritePreview; readonly databaseLabel?: string }) {
  const [open, setOpen] = useState(false);
  const decline = useDeclineWrite();
  const now = useNow(true);
  const remaining = Date.parse(preview.expiresAt) - now;
  const expired = remaining <= 0;

  return (
    <section aria-labelledby="write-preview-title" className="relative flex">
      <div aria-hidden="true" className="hatch-write w-2 shrink-0 border-l-4 border-write sm:w-3" />
      <div className="min-w-0 flex-1 border-y border-r border-write bg-sheet">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-write/40 px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center gap-2 font-mono text-micro tracking-[0.08em] uppercase">
            <span className="bg-write px-1.5 py-0.5 font-semibold text-white">Changes data</span>
            <span className="border border-write px-1.5 py-px text-write">{preview.operation}</span>
            <span className="text-ink-3">Target</span>
            <span className="text-ink">{preview.targetTable}</span>
            {preview.isBulk && <span className="border border-write bg-write-tint px-1.5 py-px font-semibold text-write">Bulk · all rows</span>}
          </div>
          <span className={cn("font-mono text-micro tracking-[0.06em] uppercase", expired ? "font-semibold text-write" : "text-ink-2")}>
            {expired ? "Preview expired" : `Confirm within ${formatCountdown(remaining)}`}
          </span>
        </header>

        <div className="flex flex-col gap-5 px-4 py-5 sm:px-5">
          <div>
            <h2 id="write-preview-title" className="font-serif text-panel text-ink">
              Nothing has executed yet.
            </h2>
            <p className="mt-1 max-w-2xl text-body text-ink-2">
              Review the statement above and the rows below. The change runs only after you confirm, and only once.
            </p>
          </div>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-y border-rule py-3 sm:grid-cols-4">
            <div>
              <dt className="micro text-ink-3">Statement</dt>
              <dd className="font-mono text-body text-write">{preview.operation}</dd>
            </div>
            <div>
              <dt className="micro text-ink-3">Table</dt>
              <dd className="font-mono text-body text-ink">{preview.targetTable}</dd>
            </div>
            <div>
              <dt className="micro text-ink-3">{preview.operation === "INSERT" ? "Rows to add" : "Rows affected (est.)"}</dt>
              <dd className="font-mono text-body tabular text-ink">{preview.affectedCount === null ? "Unknown" : preview.affectedCount.toLocaleString("en-GB")}</dd>
            </div>
            <div>
              <dt className="micro text-ink-3">Database</dt>
              <dd className="truncate font-mono text-body text-ink">{databaseLabel ?? "—"}</dd>
            </div>
          </dl>

          {preview.warnings.length > 0 && (
            <ul className="flex flex-col gap-1.5" aria-label="Warnings">
              {preview.warnings.map((w) => (
                <li key={w} className="flex gap-2 border-l-4 border-warn bg-warn-tint/50 px-3 py-2 text-compact text-ink">
                  <span className="micro mt-0.5 text-warn">Warn</span>
                  <span>{w}</span>
                </li>
              ))}
            </ul>
          )}

          {preview.sampleColumns && preview.sampleRows && preview.sampleRows.length > 0 && (
            <div>
              <h3 className="micro mb-2 text-ink-3">
                {preview.operation === "INSERT" ? "Rows to be added" : "Matching rows"} · showing {preview.sampleRows.length}
                {preview.affectedCount !== null && preview.affectedCount > preview.sampleRows.length ? ` of ${preview.affectedCount.toLocaleString("en-GB")}` : ""}
              </h3>
              <div className="relative overflow-x-auto border border-rule" role="region" aria-label="Preview rows" tabIndex={0}>
                <table className="w-full border-collapse text-left text-compact">
                  <thead className="bg-well">
                    <tr>
                      {preview.sampleColumns.map((c) => (
                        <th key={c.name} scope="col" className="border-b border-rule-strong px-3 py-1.5 font-mono text-micro font-medium whitespace-nowrap text-ink">
                          {c.name}
                          <span className="ml-1.5 font-normal text-ink-3">{c.dataType}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.sampleRows.map((r, i) => (
                      <tr key={i} className="border-b border-rule last:border-b-0">
                        {r.map((cell, j) => (
                          <td key={j} className={cn("px-3 py-1.5 whitespace-nowrap", cell.kind === "number" && "text-right")}>
                            <CellView cell={cell} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {decline.error && <Notice tone="write" role="alert" title="Could not decline.">{errorMessage(decline.error)}</Notice>}

          <div className="flex flex-col-reverse gap-2 border-t border-rule pt-4 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => decline.mutate(preview.confirmationId)} disabled={decline.isPending || expired}>
              {decline.isPending ? "Declining…" : "Decline — do not run"}
            </Button>
            <Button variant="danger" onClick={() => setOpen(true)} disabled={expired || decline.isPending}>
              Review and confirm…
            </Button>
          </div>
        </div>
      </div>
      {open && <WriteConfirmationDialog open onClose={() => setOpen(false)} preview={preview} databaseLabel={databaseLabel} />}
    </section>
  );
}
