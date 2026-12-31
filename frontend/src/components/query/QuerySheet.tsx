import { useServices } from "../../services/context";
import { useNavigate } from "react-router-dom";
import { PencilLine, Square } from "lucide-react";
import type { QueryRecord, Role } from "../../types/domain";
import { useCancelRun } from "../../hooks/useQueryRun";
import { usePreferences } from "../../hooks/usePreferences";
import { useNow } from "../../hooks/useNow";
import { QUERY_STATUS_LABEL, TRACE_STAGES } from "../../utils/constants";
import { formatDuration, formatTimestamp, queryRef } from "../../utils/format";
import { errorMessage } from "../../services/contracts/errors";
import { Button } from "../ui/Button";
import { Notice } from "../ui/Feedback";
import { LiveAnnouncer, MetaItem } from "../ui/misc";
import { StatusMark } from "../ui/StatusMark";
import { ResultTable } from "../results/ResultTable";
import { OutcomeNotice } from "./OutcomeNotice";
import { QueryHeadline } from "./QueryHeadline";
import { QueryTraceRail } from "./QueryTraceRail";
import { SqlPanel } from "./SqlPanel";
import { WritePreviewSheet } from "./WritePreviewSheet";

interface Props {
  readonly record: QueryRecord;
  readonly mode: "live" | "history";
  readonly myRole: Exclude<Role, "applicant">;
  readonly myUserId: string;
  readonly databaseLabel?: string;
}

/** The proof sheet: question → trace → SQL → (preview) → result. */
export function QuerySheet({ record, mode, myRole, myUserId, databaseLabel }: Props) {
  const { mode: serviceMode } = useServices();
  const navigate = useNavigate();
  const prefs = usePreferences();
  const cancel = useCancelRun();
  const live = record.status === "in_progress";
  const now = useNow(live && mode === "live");
  const hour12 = prefs.timeFormat === "12h";

  const elapsed = record.durationMs ?? (live ? Math.max(0, now - Date.parse(record.submittedAt)) : undefined);
  const stageLabel = TRACE_STAGES.find((s) => s.id === record.currentStage)?.label;
  const canCancel = serviceMode === "mock" && mode === "live" && live && record.requester.id === myUserId;
  const isWrite = record.operation !== undefined && record.operation !== "SELECT";
  const cancelTooLate = cancel.isSuccess && cancel.data.status !== "cancelled";

  const editAsNew = () => navigate("/query", { state: { draft: record.question, userId: myUserId } });
  const showEditAsNew = record.status !== "in_progress" && record.status !== "awaiting_confirmation" && record.status !== "outcome_unknown";

  return (
    <article className="flex flex-col gap-6" aria-busy={live}>
      <LiveAnnouncer message={`Query ${queryRef(record.id)}: ${QUERY_STATUS_LABEL[record.status]}${live && stageLabel ? `, ${stageLabel}` : ""}`} />
      <QueryHeadline record={record} databaseLabel={databaseLabel} />

      <div className="flex flex-col gap-4 border-y border-rule py-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <StatusMark status={record.status} />
          <dl className="flex flex-wrap gap-x-6 gap-y-2">
            <MetaItem label="Query">{queryRef(record.id)}</MetaItem>
            {myRole === "owner" && <MetaItem label="Requester">{record.requester.name}</MetaItem>}
            <MetaItem label="Started">{formatTimestamp(record.submittedAt, hour12)}</MetaItem>
            {elapsed !== undefined && <MetaItem label={live ? "Elapsed" : "Duration"}>{formatDuration(elapsed)}</MetaItem>}
            {live && <MetaItem label="Current stage">{stageLabel ?? "Not reported"}</MetaItem>}
            {record.validationStatus && !live && (
              <MetaItem label="SQL validation">
                {{ passed: "Passed", rejected: "Rejected", not_run: "Not run" }[record.validationStatus]}
              </MetaItem>
            )}
            {record.validationStatus && !live && (
              <MetaItem label="Execution">
                {record.executionStartedAt ? QUERY_STATUS_LABEL[record.status] : "Not started"}
              </MetaItem>
            )}
            {record.operation && <MetaItem label="Operation">{record.operation}</MetaItem>}
          </dl>
        </div>
        <div className="flex flex-wrap gap-2">
          {canCancel && (
            <Button variant="secondary" size="sm" onClick={() => cancel.mutate(record.id)} disabled={cancel.isPending}>
              <Square className="size-3" aria-hidden="true" />
              {cancel.isPending ? "Requesting cancel…" : "Cancel run"}
            </Button>
          )}
          {showEditAsNew && (
            <Button variant="secondary" size="sm" onClick={editAsNew}>
              <PencilLine className="size-3.5" aria-hidden="true" />
              Edit as new question
            </Button>
          )}
        </div>
      </div>

      {cancel.error && <Notice tone="write" role="alert" title="Cancellation could not be confirmed.">{errorMessage(cancel.error)} The status shown is the latest reported by the service.</Notice>}
      {cancelTooLate && <Notice tone="info" role="status" title="The run had already moved past the point where it could be cancelled.">The status shown is the outcome reported by the service.</Notice>}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[176px_minmax(0,1fr)] lg:gap-10">
        <div className="min-w-0 lg:sticky lg:top-6 lg:self-start">
          <QueryTraceRail record={record} readOnly={serviceMode === "api"} />
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          {mode === "history" && record.snapshotAt && (
            <p className="border-l-4 border-info bg-sheet px-3 py-2 text-compact text-ink-2">
              <span className="micro mr-2 text-info">Stored snapshot</span>
              Viewing history never re-runs the query. Result as of {formatTimestamp(record.snapshotAt, hour12)}; the data may have changed since.
            </p>
          )}

          {record.sql ? (
            <SqlPanel
              sql={record.sql}
              operation={record.operation}
              collapsible={!isWrite && record.status === "succeeded"}
              caption={record.validationStatus === "rejected" ? "Rejected SQL" : isWrite ? "Statement to review" : "Generated SQL"}
            />
          ) : live ? (
            <div className="border border-dashed border-rule-strong bg-sheet px-4 py-6 text-compact text-ink-3" role="status">
              <span className="micro mr-2">SQL</span>
              {serviceMode === "api" ? "Processing question..." : record.currentStage === "asked" || record.currentStage === "schema" ? "Reading the schema…" : "Generating SQL…"}
            </div>
          ) : null}

          {record.status === "awaiting_confirmation" && record.preview && (
            mode === "live" && myRole === "owner" ? (
              <WritePreviewSheet preview={record.preview} databaseLabel={databaseLabel} />
            ) : (
              <Notice tone="warn" title="Awaiting the Owner's confirmation.">
                {mode === "history" ? "Open this query from the Ask page to review the preview." : "Only the workspace Owner can confirm a write."}
              </Notice>
            )
          )}

          <OutcomeNotice
            record={record}
            actions={record.status === "outcome_unknown" ? (
              <Button variant="secondary" onClick={() => navigate("/history")}>Open history</Button>
            ) : undefined}
          />

          {record.status === "succeeded" && record.result && (
            <ResultTable
              result={record.result}
              executedAt={record.finishedAt ? formatTimestamp(record.finishedAt, hour12) : undefined}
              snapshotAt={mode === "history" && record.snapshotAt ? formatTimestamp(record.snapshotAt, hour12) : undefined}
            />
          )}
        </div>
      </div>
    </article>
  );
}
