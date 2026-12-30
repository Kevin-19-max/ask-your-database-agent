import { useState } from "react";
import type { GeneratedInvitation } from "../../types/domain";
import { useGenerateInvitation, useInvitation } from "../../hooks/useMembership";
import { usePreferences } from "../../hooks/usePreferences";
import { useCurrentWorkspace } from "../../hooks/useWorkspace";
import { errorMessage } from "../../services/contracts/errors";
import { formatTimestamp } from "../../utils/format";
import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";
import { ErrorNotice, Loading, Notice } from "../../components/ui/Feedback";
import { CopyButton, SectionHeading } from "../../components/ui/misc";

export function InvitationsPage() {
  const prefs = usePreferences();
  const ws = useCurrentWorkspace();
  const inv = useInvitation();
  const gen = useGenerateInvitation();
  // The generated key lives only in component memory and is shown once.
  const [fresh, setFresh] = useState<GeneratedInvitation | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);

  if (inv.isLoading) return <Loading label="Loading invitation" />;
  if (inv.isError) return <ErrorNotice error={inv.error} />;
  const active = ws.data?.state === "active";

  const generate = () =>
    gen.mutate(undefined, {
      onSuccess: (g) => {
        setFresh(g);
        setConfirmReplace(false);
        gen.reset();
      },
    });

  return (
    <section aria-labelledby="inv-h" className="flex flex-col gap-5">
      <SectionHeading id="inv-h" title="Invitation" aside="One active key at a time" />
      <p className="max-w-2xl text-compact text-ink-2">
        An invitation lets someone <em>request</em> access. It never grants access by itself — you approve or reject each request.
        Generating a new key immediately invalidates the previous one; existing members and pending requests are unaffected.
      </p>

      {!active && <Notice tone="warn" title="Invitations are available once the database connection is validated." />}

      {fresh ? (
        <div className="border-2 border-ink bg-sheet">
          <div className="border-b border-rule px-4 py-2.5">
            <span className="micro text-ink-3">New invitation · shown once</span>
          </div>
          <div className="flex flex-col gap-4 px-4 py-4">
            <div>
              <div className="micro mb-1 text-ink-3">Invitation URL</div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 border border-rule bg-paper px-3 py-2 font-mono text-compact break-all text-ink">{fresh.url}</code>
                <CopyButton value={fresh.url} label="Copy URL" />
              </div>
            </div>
            <div>
              <div className="micro mb-1 text-ink-3">Key</div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="border border-rule bg-paper px-3 py-2 font-mono text-body tracking-[0.08em] text-ink">{fresh.key}</code>
                <CopyButton value={fresh.key} label="Copy key" />
              </div>
            </div>
            <p className="text-compact text-ink-2">Share it outside this application. After you leave this page, only the fact that a key exists is shown.</p>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 border border-rule bg-sheet px-4 py-3">
          <span className="text-body text-ink">
            {inv.data?.hasKey
              ? <>An invitation key exists{inv.data.createdAt && <span className="text-ink-3"> · created {formatTimestamp(inv.data.createdAt, prefs.timeFormat === "12h")}</span>}</>
              : "No invitation key has been generated."}
          </span>
          {inv.data?.hasKey ? (
            <Button variant="secondary" disabled={!active} onClick={() => setConfirmReplace(true)}>Replace key…</Button>
          ) : (
            <Button variant="primary" disabled={!active || gen.isPending} onClick={generate}>{gen.isPending ? "Generating…" : "Generate invitation"}</Button>
          )}
        </div>
      )}
      {fresh && <div><Button variant="secondary" onClick={() => setConfirmReplace(true)}>Replace key…</Button></div>}
      {gen.error && !confirmReplace && <Notice tone="write" role="alert" title="No invitation was generated.">{errorMessage(gen.error)}</Notice>}
      <p className="text-compact text-ink-3">Revoking without replacement is not available in this version; replacing the key invalidates the old one.</p>

      <Dialog
        open={confirmReplace}
        onClose={() => !gen.isPending && setConfirmReplace(false)}
        dismissible={!gen.isPending}
        title="Replace the invitation key?"
        eyebrow="Invitation"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmReplace(false)} disabled={gen.isPending} data-autofocus>Keep current key</Button>
            <Button variant="ink" onClick={generate} disabled={gen.isPending}>{gen.isPending ? "Replacing…" : "Replace key"}</Button>
          </>
        }
      >
        <p className="text-body text-ink">The current key and URL stop working immediately. Anyone holding them will see a generic “invitation not valid” message.</p>
        {gen.error && <Notice tone="write" role="alert" className="mt-3" title="No invitation was generated.">{errorMessage(gen.error)}</Notice>}
      </Dialog>
    </section>
  );
}
