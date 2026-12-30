import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Maximize2, Search } from "lucide-react";
import type { CellValue, QueryResult } from "../../types/domain";
import { cellToText, compareCells, isLongCell } from "../../utils/cells";
import { cn } from "../../utils/cn";
import { formatDuration } from "../../utils/format";
import { usePreferences } from "../../hooks/usePreferences";
import { CellView } from "./CellView";
import { Dialog } from "../ui/Dialog";
import { Button } from "../ui/Button";
import { Notice } from "../ui/Feedback";
import { CopyButton } from "../ui/misc";

const PAGE = 100;

interface Sort {
  readonly col: number;
  readonly dir: 1 | -1;
}

export function ResultTable({
  result,
  executedAt,
  snapshotAt,
  rowLimit,
}: {
  readonly result: QueryResult;
  readonly executedAt?: string;
  readonly snapshotAt?: string;
  /** Backend-declared row cap; displayed in the truncation notice. */
  readonly rowLimit?: number;
}) {
  const prefs = usePreferences();
  const searchId = useId();
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<Sort | null>(null);
  const [visible, setVisible] = useState(PAGE);
  const [expanded, setExpanded] = useState<{ column: string; cell: CellValue } | null>(null);

  const numericCols = useMemo(
    () => result.columns.map((_, ci) => result.rows.length > 0 && result.rows.every((r) => r[ci].kind === "number" || r[ci].kind === "null")),
    [result],
  );

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    let out = result.rows.map((r, i) => ({ r, i }));
    if (q) out = out.filter(({ r }) => r.some((c) => cellToText(c).toLowerCase().includes(q)));
    if (sort) out = [...out].sort((a, b) => compareCells(a.r[sort.col], b.r[sort.col], sort.dir) || a.i - b.i);
    return out;
  }, [result.rows, filter, sort]);

  const shown = rows.slice(0, visible);
  const compact = prefs.tableDensity === "compact";

  const toggleSort = (col: number) =>
    setSort((s) => (s?.col !== col ? { col, dir: 1 } : s.dir === 1 ? { col, dir: -1 } : null));

  /** Arrow-key navigation across header and body cells. */
  const onGridKey = (e: KeyboardEvent<HTMLTableElement>) => {
    const keys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(e.key)) return;
    const cell = (e.target as HTMLElement).closest<HTMLElement>("[data-r]");
    if (!cell) return;
    const r = Number(cell.dataset.r);
    const c = Number(cell.dataset.c);
    let nr = r;
    let nc = c;
    if (e.key === "ArrowUp") nr = Math.max(-1, r - 1);
    if (e.key === "ArrowDown") nr = Math.min(shown.length - 1, r + 1);
    if (e.key === "ArrowLeft") nc = Math.max(0, c - 1);
    if (e.key === "ArrowRight") nc = Math.min(result.columns.length - 1, c + 1);
    if (e.key === "Home") nc = 0;
    if (e.key === "End") nc = result.columns.length - 1;
    const next = e.currentTarget.querySelector<HTMLElement>(`[data-r="${nr}"][data-c="${nc}"]`);
    if (next) {
      e.preventDefault();
      (next.querySelector<HTMLElement>("button") ?? next).focus();
    }
  };

  const isWriteSummary = result.statement !== "SELECT";

  return (
    <section aria-label="Query result" className="flex flex-col gap-3">
      <dl className="flex flex-wrap gap-x-6 gap-y-1 border-y border-rule py-2 font-mono text-micro tracking-[0.06em] uppercase">
        <div className="flex gap-1.5"><dt className="text-ink-3">Statement</dt><dd className={cn(isWriteSummary ? "text-write" : "text-ink")}>{result.statement}</dd></div>
        <div className="flex gap-1.5"><dt className="text-ink-3">Rows</dt><dd className="tabular text-ink">{result.rowCount.toLocaleString("en-GB")}{result.truncated ? "+" : ""}</dd></div>
        <div className="flex gap-1.5"><dt className="text-ink-3">Columns</dt><dd className="tabular text-ink">{result.columns.length}</dd></div>
        <div className="flex gap-1.5"><dt className="text-ink-3">Execution</dt><dd className="tabular text-ink">{formatDuration(result.durationMs)}</dd></div>
        {executedAt && <div className="flex gap-1.5"><dt className="text-ink-3">Executed</dt><dd className="text-ink">{executedAt}</dd></div>}
        {snapshotAt && <div className="flex gap-1.5"><dt className="text-ink-3">Result as of</dt><dd className="text-ink">{snapshotAt}</dd></div>}
      </dl>

      {result.truncated && (
        <Notice tone="warn" title={`Result truncated at the ${rowLimit ? `${rowLimit.toLocaleString("en-GB")}-row ` : ""}limit.`} label="Truncated">
          The database returned more data than the result cap allows. Only the loaded rows are shown, and search filters loaded rows only.
        </Notice>
      )}

      {!isWriteSummary && result.rows.length > 0 && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex w-full max-w-sm flex-col gap-1">
            <label htmlFor={searchId} className="micro text-ink-3">
              Find in {result.truncated ? "loaded " : ""}rows
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
              <input
                id={searchId}
                type="search"
                value={filter}
                onChange={(e) => { setFilter(e.target.value); setVisible(PAGE); }}
                className="h-10 w-full rounded-ctl border border-rule-strong bg-sheet pr-3 pl-8 text-compact hover:border-ink focus:border-ink focus:outline-2 focus:outline-offset-0 focus:outline-ink"
                placeholder="Filter values"
              />
            </div>
          </div>
          <p className="font-mono text-micro text-ink-3 uppercase" aria-live="polite">
            {filter ? `${rows.length} of ${result.rows.length} loaded rows match` : `${result.rows.length} loaded rows`}
          </p>
        </div>
      )}

      <div
        role="region"
        aria-label="Result rows, scrollable"
        tabIndex={0}
        className="relative max-h-[560px] overflow-auto border border-ink bg-sheet"
      >
        <table className="w-full border-collapse text-left text-compact" onKeyDown={onGridKey}>
          <caption className="sr-only">
            {result.statement} result with {result.columns.length} columns and {result.rowCount} rows. Use arrow keys to move between cells.
          </caption>
          <thead className="sticky top-0 z-10 bg-well">
            <tr>
              <th scope="col" className="w-10 border-b border-ink px-2 py-2 text-right font-mono text-micro font-normal text-ink-3">
                <span className="sr-only">Row number</span>#
              </th>
              {result.columns.map((c, ci) => {
                const active = sort?.col === ci;
                const ariaSort = active ? (sort.dir === 1 ? "ascending" : "descending") : "none";
                return (
                  <th
                    key={c.name + ci}
                    scope="col"
                    aria-sort={isWriteSummary ? undefined : ariaSort}
                    data-r={-1}
                    data-c={ci}
                    className={cn("border-b border-l border-ink border-l-rule px-0 py-0 align-bottom font-normal", numericCols[ci] && "text-right")}
                  >
                    {isWriteSummary ? (
                      <div className="px-3 py-2"><HeaderLabel name={c.name} type={c.dataType} /></div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => toggleSort(ci)}
                        className={cn("flex w-full items-end gap-2 px-3 py-2 hover:bg-rule/50", numericCols[ci] ? "flex-row-reverse text-right" : "text-left")}
                      >
                        <HeaderLabel name={c.name} type={c.dataType} />
                        <span className="mb-0.5 text-ink-3" aria-hidden="true">
                          {active ? (sort.dir === 1 ? <ArrowUp className="size-3.5 text-ink" /> : <ArrowDown className="size-3.5 text-ink" />) : <ArrowUpDown className="size-3.5" />}
                        </span>
                        <span className="sr-only">, sort</span>
                      </button>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.map(({ r, i }, ri) => (
              <tr key={i} className="border-b border-rule last:border-b-0 hover:bg-paper">
                <td className={cn("px-2 text-right font-mono text-micro text-ink-3 tabular", compact ? "py-1" : "py-2")}>{i + 1}</td>
                {r.map((cell, ci) => {
                  const long = isLongCell(cell);
                  return (
                    <td
                      key={ci}
                      data-r={ri}
                      data-c={ci}
                      tabIndex={long ? undefined : -1}
                      className={cn(
                        "border-l border-rule px-3 align-top whitespace-nowrap focus:outline-2 focus:-outline-offset-2 focus:outline-ink",
                        compact ? "py-1" : "py-2",
                        numericCols[ci] && "text-right",
                      )}
                    >
                      {long ? (
                        <button
                          type="button"
                          onClick={() => setExpanded({ column: result.columns[ci].name, cell })}
                          className="group inline-flex max-w-[28rem] items-start gap-1.5 text-left hover:text-ink"
                          aria-label={`Expand full value of ${result.columns[ci].name} in row ${i + 1}`}
                        >
                          <span className="truncate"><CellView cell={cell} /></span>
                          <Maximize2 className="mt-1 size-3 shrink-0 text-ink-3 group-hover:text-ink" aria-hidden="true" />
                        </button>
                      ) : (
                        <CellView cell={cell} />
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {result.rows.length === 0 && (
          <div className="border-t border-rule px-4 py-8 text-center">
            <p className="font-serif text-section text-ink">0 rows</p>
            <p className="mt-1 text-compact text-ink-2">The statement ran successfully and matched no rows.</p>
          </div>
        )}
        {result.rows.length > 0 && rows.length === 0 && (
          <div className="border-t border-rule px-4 py-6 text-center text-compact text-ink-2">No loaded rows match “{filter}”.</div>
        )}
      </div>

      {rows.length > visible && (
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono text-micro text-ink-3 uppercase">Showing 1–{visible} of {rows.length} loaded rows</span>
          <Button variant="secondary" size="sm" onClick={() => setVisible((v) => v + PAGE)}>Show {Math.min(PAGE, rows.length - visible)} more rows</Button>
        </div>
      )}

      <Dialog
        open={expanded !== null}
        onClose={() => setExpanded(null)}
        title={expanded?.column ?? ""}
        eyebrow="Full value"
        footer={expanded && <CopyButton value={cellToText(expanded.cell)} label="Copy value" />}
      >
        {expanded && (
          <div className="max-h-[60vh] overflow-auto border border-rule bg-paper p-3 font-mono text-compact break-words text-ink">
            <CellView cell={expanded.cell} full />
          </div>
        )}
      </Dialog>
    </section>
  );
}

function HeaderLabel({ name, type }: { readonly name: string; readonly type: string }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="font-mono text-compact font-medium whitespace-nowrap text-ink">{name}</span>
      <span className="font-mono text-micro whitespace-nowrap text-ink-3">{type}</span>
    </span>
  );
}
