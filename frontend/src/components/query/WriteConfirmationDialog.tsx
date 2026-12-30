import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import type { WritePreview } from "../../types/domain";
import { useConfirmWrite } from "../../hooks/useQueryRun";
import { useNow } from "../../hooks/useNow";
import { errorMessage, isServiceError } from "../../services/contracts/errors";
import { formatCountdown } from "../../utils/format";
import { Dialog } from "../ui/Dialog";
import { Button } from "../ui/Button";
import { Field } from "../ui/Field";
import { Notice } from "../ui/Feedback";

interface Props {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly preview: WritePreview;
  readonly databaseLabel?: string;
}

/**
 * Final confirmation. Sends only the single-use confirmation ID (and the
 * typed table name for service-flagged bulk statements) — never SQL.
 */
export function WriteConfirmationDialog({ open, onClose, preview, databaseLabel }: Props) {
  const confirm = useConfirmWrite();
  const now = useNow(open);
  const remaining = Date.parse(preview.expiresAt) - now;
  const expired = remaining <= 0;

  const [bulkStep, setBulkStep] = useState<"warning" | "confirm">(preview.isBulk ? "warning" : "confirm");
  const [ack, setAck] = useState(false);
  const [typedDelete, setTypedDelete] = useState("");
  const [typedTable, setTypedTable] = useState("");

  const needsDeleteWord = preview.operation === "DELETE";
  const deleteOk = !needsDeleteWord || typedDelete === "DELETE";
  const tableOk = !preview.isBulk || typedTable === preview.targetTable;
  const ready = ack && deleteOk && tableOk && !expired && !confirm.isPending && bulkStep === "confirm";

  const close = () => {
    if (confirm.isPending) return;
    onClose();
  };

  const submit = () => {
    if (!ready) return;
    confirm.mutate(
      { confirmationId: preview.confirmationId, typedTableName: preview.isBulk ? typedTable : undefined },
      {
        onSuccess: () => onClose(),
      },
    );
  };

  const count = preview.affectedCount;
  const countText = count === null ? "an unknown number of" : count.toLocaleString("en-GB");
  const fieldError = isServiceError(confirm.error) ? confirm.error.fieldErrors?.typedTableName : undefined;

  return (
    <Dialog
      open={open}
      onClose={close}
      dismissible={!confirm.isPending}
      tone="write"
      size="lg"
      eyebrow={`Changes data · ${preview.operation} · ${preview.targetTable}`}
      title={bulkStep === "warning" ? "This statement affects every row" : `Confirm ${preview.operation.toLowerCase()} on ${preview.targetTable}`}
      footer={
        bulkStep === "warning" ? (
          <>
            <Button variant="secondary" onClick={close} data-autofocus>
              Go back
            </Button>
            <Button variant="danger" onClick={() => setBulkStep("confirm")} disabled={expired}>
              Continue to override
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={close} disabled={confirm.isPending}>
              Cancel
            </Button>
            <Button variant="danger" onClick={submit} disabled={!ready} aria-describedby="confirm-requirements">
              {confirm.isPending ? "Executing…" : `Execute ${preview.operation}`}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-3 font-mono text-micro tracking-[0.06em] uppercase">
          <span className="text-ink-3">
            Database <span className="text-ink">{databaseLabel ?? "—"}</span>
          </span>
          <span className={expired ? "font-semibold text-write" : "text-ink-2"} aria-live="polite">
            {expired ? "Confirmation expired" : `Expires in ${formatCountdown(remaining)}`}
          </span>
        </div>

        {bulkStep === "warning" ? (
          <div className="flex flex-col gap-3">
            <div className="hatch-write border-2 border-write p-0.5">
              <div className="bg-sheet px-4 py-3">
                <div className="flex items-center gap-2 font-mono text-compact font-semibold tracking-[0.06em] text-write uppercase">
                  <AlertTriangle className="size-4" aria-hidden="true" />
                  Blocked by default: affects all rows
                </div>
                <p className="mt-2 text-body text-ink">
                  The service flagged this {preview.operation} as a bulk statement. It would change {countText} rows in{" "}
                  <code className="font-mono">{preview.targetTable}</code> — every row in the table.
                </p>
              </div>
            </div>
            <p className="text-compact text-ink-2">
              Bulk statements need an additional deliberate step. If this is not what you intended, go back and ask a narrower question
              that names the specific rows.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-body text-ink">
              Nothing has executed yet. Executing will run the previewed statement once against{" "}
              <span className="font-mono text-compact">{databaseLabel ?? "the connected database"}</span>, changing {countText}{" "}
              {count === 1 ? "row" : "rows"} in <span className="font-mono text-compact">{preview.targetTable}</span>.
            </p>
            {preview.warnings.length > 0 && (
              <ul className="flex flex-col gap-1 border-l-4 border-warn bg-warn-tint/50 py-2 pr-3 pl-3 text-compact text-ink">
                {preview.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
            <div id="confirm-requirements" className="flex flex-col gap-4">
              <label className="flex items-start gap-3 text-body text-ink">
                <input
                  type="checkbox"
                  checked={ack}
                  onChange={(e) => setAck(e.target.checked)}
                  className="mt-1 size-4 shrink-0 accent-ink"
                  data-autofocus
                />
                <span>
                  I have reviewed the SQL and the {countText} {count === 1 ? "row" : "rows"} it will {preview.operation === "INSERT" ? "add" : preview.operation === "UPDATE" ? "change" : "delete"}.
                </span>
              </label>
              {needsDeleteWord && (
                <Field
                  label='Type "DELETE" to confirm'
                  mono
                  autoComplete="off"
                  spellCheck={false}
                  value={typedDelete}
                  onChange={(e) => setTypedDelete(e.target.value)}
                  hint="Case-sensitive."
                  error={typedDelete.length > 0 && !deleteOk ? "Type DELETE in capital letters." : undefined}
                />
              )}
              {preview.isBulk && (
                <Field
                  label={`Type the table name "${preview.targetTable}"`}
                  mono
                  autoComplete="off"
                  spellCheck={false}
                  value={typedTable}
                  onChange={(e) => setTypedTable(e.target.value)}
                  hint="Required because this statement affects all rows."
                  error={fieldError ?? (typedTable.length > 0 && !tableOk ? "The table name does not match." : undefined)}
                />
              )}
            </div>
            {confirm.error && (
              <Notice tone="write" role="alert" title="The write was not executed.">
                {errorMessage(confirm.error)}
              </Notice>
            )}
            {expired && !confirm.error && (
              <Notice tone="warn" role="alert" title="This confirmation has expired.">
                Nothing was executed. Close this dialog and submit the request again to get a fresh preview.
              </Notice>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
