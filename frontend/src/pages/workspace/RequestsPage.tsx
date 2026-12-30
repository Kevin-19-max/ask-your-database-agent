import { useAccessRequests, useDecideRequest } from "../../hooks/useMembership";
import { usePreferences } from "../../hooks/usePreferences";
import { errorMessage } from "../../services/contracts/errors";
import { formatShortTime } from "../../utils/format";
import { Button } from "../../components/ui/Button";
import { EmptyState, ErrorNotice, Loading, Notice } from "../../components/ui/Feedback";
import { SectionHeading } from "../../components/ui/misc";
import { Glyph } from "../../components/ui/StatusMark";

export function RequestsPage() {
  const prefs = usePreferences();
  const requests = useAccessRequests();
  const decide = useDecideRequest();

  if (requests.isLoading) return <Loading label="Loading access requests" />;
  if (requests.isError) return <ErrorNotice error={requests.error} />;
  const list = requests.data ?? [];
  const pending = list.filter((r) => r.status === "pending");
  const decided = list.filter((r) => r.status !== "pending");
  const busyId = decide.isPending ? decide.variables?.requestId : undefined;

  return (
    <div className="flex flex-col gap-10">
      <section aria-labelledby="pending-h" className="flex flex-col gap-4">
        <SectionHeading id="pending-h" index="01" title="Pending" aside={`${pending.length} awaiting decision`} />
        {decide.error && <Notice tone="write" role="alert" title="The decision was not applied.">{errorMessage(decide.error)} The list shows the current state.</Notice>}
        {decide.isSuccess && (
          <Notice tone="ok" role="status" title={`Request ${decide.data.status}.`}>
            {decide.data.status === "approved" ? `${decide.data.requester.name} is now a Regular User.` : `${decide.data.requester.name} was not granted access.`}
          </Notice>
        )}
        {pending.length === 0 ? (
          <EmptyState title="No pending requests.">Applicants who open a valid invitation and request access appear here.</EmptyState>
        ) : (
          <ul className="flex flex-col border-t border-ink">
            {pending.map((r) => (
              <li key={r.id} className="flex flex-col gap-3 border-b border-rule py-4 md:flex-row md:items-start md:justify-between">
                <div className="min-w-0">
                  <p className="text-body font-medium text-ink">{r.requester.name}</p>
                  <p className="font-mono text-micro text-ink-2">{r.requester.email}</p>
                  <p className="mt-1 font-mono text-micro tracking-[0.04em] text-ink-3 uppercase">
                    Requested {formatShortTime(r.requestedAt, prefs.timeFormat === "12h")} · Role on approval: Regular user
                  </p>
                  {r.message && <blockquote className="mt-2 max-w-xl border-l-2 border-rule-strong pl-3 text-compact text-ink-2">{r.message}</blockquote>}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button variant="secondary" size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ requestId: r.id, decision: "reject" })}>
                    {busyId === r.id && decide.variables?.decision === "reject" ? "Rejecting…" : "Reject"}<span className="sr-only"> {r.requester.name}</span>
                  </Button>
                  <Button variant="ink" size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ requestId: r.id, decision: "approve" })}>
                    {busyId === r.id && decide.variables?.decision === "approve" ? "Approving…" : "Approve"}<span className="sr-only"> {r.requester.name}</span>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {decided.length > 0 && (
        <section aria-labelledby="decided-h" className="flex flex-col gap-4">
          <SectionHeading id="decided-h" index="02" title="Decided" aside="Decisions are final" />
          <ul className="flex flex-col border-t border-rule">
            {decided.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-rule py-3">
                <span className="text-compact text-ink">{r.requester.name} <span className="font-mono text-micro text-ink-3">{r.requester.email}</span></span>
                <span className={r.status === "approved" ? "inline-flex items-center gap-1.5 font-mono text-micro text-ok uppercase" : "inline-flex items-center gap-1.5 font-mono text-micro text-ink-2 uppercase"}>
                  <Glyph glyph={r.status === "approved" ? "solid" : "cross"} />
                  {r.status}{r.decidedAt && ` · ${formatShortTime(r.decidedAt, prefs.timeFormat === "12h")}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
