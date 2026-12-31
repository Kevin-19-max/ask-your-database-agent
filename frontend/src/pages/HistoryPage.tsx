import { useServices } from "../services/context";
import { useId, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { HistoryFilter, QueryStatus, SqlOperation } from "../types/domain";
import { useHistory } from "../hooks/useHistory";
import { useMembers } from "../hooks/useMembership";
import { useConnectionLine, useCurrentWorkspace } from "../hooks/useWorkspace";
import { QUERY_STATUS_LABEL } from "../utils/constants";
import { HistoryTable } from "../components/history/HistoryTable";
import { EmptyState, ErrorNotice, Loading } from "../components/ui/Feedback";
import { PageHeader } from "../components/ui/misc";
import { Button, ButtonLink } from "../components/ui/Button";

const STATUSES = Object.keys(QUERY_STATUS_LABEL) as QueryStatus[];
const OPERATIONS: SqlOperation[] = ["SELECT", "INSERT", "UPDATE", "DELETE"];
const selectCls = "h-10 w-full rounded-ctl border border-rule-strong bg-sheet px-2 text-compact text-ink hover:border-ink";

function asStatus(v: string | null): QueryStatus | "" {
  return v && (STATUSES as string[]).includes(v) ? (v as QueryStatus) : "";
}
function asOperation(v: string | null): SqlOperation | "" {
  return v && (OPERATIONS as string[]).includes(v) ? (v as SqlOperation) : "";
}
const asDate = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");

export function HistoryPage() {
  const id = useId();
  const { writes } = useServices().capabilities;
  const statuses: QueryStatus[] = writes ? STATUSES : ["in_progress", "succeeded", "not_generated", "blocked", "denied", "failed", "timed_out"];
  const operations: SqlOperation[] = writes ? OPERATIONS : ["SELECT"];
  const ws = useCurrentWorkspace();
  const line = useConnectionLine();
  const isOwner = ws.data?.myRole === "owner";
  const [params, setParams] = useSearchParams();
  // Free-text search may contain data values, so it stays out of the URL.
  const [search, setSearch] = useState("");

  const filter: HistoryFilter = {
    search,
    status: asStatus(params.get("status")),
    operation: asOperation(params.get("op")),
    from: asDate(params.get("from")),
    to: asDate(params.get("to")),
    requester: isOwner ? params.get("member") ?? "" : "",
  };
  const history = useHistory(filter, Boolean(ws.data));
  const members = useMembers(isOwner);

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const anyFilter = Boolean(search || filter.status || filter.operation || filter.from || filter.to || filter.requester);

  if (ws.isLoading) return <Loading label="Opening history" />;
  if (ws.isError) return <ErrorNotice error={ws.error} />;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader index="03 · History" title={isOwner ? "Workspace history" : "Your history"}>
        {isOwner
          ? "Every question asked in this workspace, newest first. Opening a record shows its stored snapshot and never re-runs it."
          : "Questions you have asked in this workspace, newest first. Other members’ questions are not visible to you."}
      </PageHeader>

      <form role="search" aria-label="Filter history" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6" onSubmit={(e) => e.preventDefault()}>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <label htmlFor={`${id}-q`} className="micro text-ink-3">Search</label>
          <input id={`${id}-q`} type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Question text or reference" className={selectCls + " px-3"} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-s`} className="micro text-ink-3">Status</label>
          <select id={`${id}-s`} value={filter.status} onChange={(e) => setParam("status", e.target.value)} className={selectCls}>
            <option value="">All statuses</option>
            {statuses.map((s) => <option key={s} value={s}>{QUERY_STATUS_LABEL[s]}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-o`} className="micro text-ink-3">Operation</label>
          <select id={`${id}-o`} value={filter.operation} onChange={(e) => setParam("op", e.target.value)} className={selectCls}>
            <option value="">All operations</option>
            {operations.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-f`} className="micro text-ink-3">From</label>
          <input id={`${id}-f`} type="date" value={filter.from} onChange={(e) => setParam("from", e.target.value)} className={selectCls} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-t`} className="micro text-ink-3">To</label>
          <input id={`${id}-t`} type="date" value={filter.to} onChange={(e) => setParam("to", e.target.value)} className={selectCls} />
        </div>
        {isOwner && (
          <div className="flex flex-col gap-1 sm:col-span-2 lg:col-span-2">
            <label htmlFor={`${id}-m`} className="micro text-ink-3">Member</label>
            <select id={`${id}-m`} value={filter.requester} onChange={(e) => setParam("member", e.target.value)} className={selectCls}>
              <option value="">All members</option>
              {(members.data ?? []).map((m) => <option key={m.user.id} value={m.user.id}>{m.user.name}</option>)}
            </select>
          </div>
        )}
        {anyFilter && (
          <div className="flex items-end">
            <Button variant="ghost" onClick={() => { setSearch(""); setParams(new URLSearchParams(), { replace: true }); }}>Clear filters</Button>
          </div>
        )}
      </form>

      {history.isLoading && <Loading label="Loading history" />}
      {history.isError && <ErrorNotice error={history.error} title="History could not be retrieved." />}
      {history.data && (
        <>
          <p className="font-mono text-micro text-ink-3 uppercase" aria-live="polite">
            {history.data.total} {history.data.total === 1 ? "record" : "records"}{anyFilter ? " match the filters" : ""}
          </p>
          {history.data.items.length === 0 ? (
            <EmptyState
              title={anyFilter ? "No loaded records match these filters." : "No questions yet."}
              action={anyFilter ? undefined : <ButtonLink to="/query" variant="primary">Ask a question</ButtonLink>}
            >
              {anyFilter ? "Adjust or clear the filters to see more records." : "Each question you ask is recorded here with its status, SQL and stored result."}
            </EmptyState>
          ) : (
            <HistoryTable items={history.data.items} showRequester={isOwner} databaseLabel={line.data?.databaseLabel} />
          )}
          {history.hasNextPage && (
            <Button variant="secondary" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
              {history.isFetchingNextPage ? "Loading..." : "Load older records"}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
