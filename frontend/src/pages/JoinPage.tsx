import { useId, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../services/context";
import { qk } from "../hooks/queryKeys";
import { errorMessage } from "../services/contracts/errors";
import { Button } from "../components/ui/Button";
import { Field } from "../components/ui/Field";
import { Loading, Notice } from "../components/ui/Feedback";
import { Glyph } from "../components/ui/StatusMark";
import { LiveAnnouncer } from "../components/ui/misc";

function KeyEntry() {
  const navigate = useNavigate();
  const [key, setKey] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const k = key.trim();
    if (k) navigate(`/join/${encodeURIComponent(k)}`);
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 border-t border-rule pt-5 sm:flex-row sm:items-end">
      <Field label="Invitation key" mono autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} className="flex-1" />
      <Button type="submit" variant="secondary" disabled={!key.trim()}>Check key</Button>
    </form>
  );
}

/** Applicant access request. Reveals nothing about the workspace. */
export function JoinPage() {
  const { key = "" } = useParams();
  const { services } = useApp();
  const client = useQueryClient();
  const msgId = useId();
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const check = useQuery({ queryKey: qk.join(key), queryFn: () => services.join.check(key), enabled: key.length > 0, staleTime: 0 });

  const requestAccess = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await services.join.requestAccess(key, message);
      client.setQueryData(qk.join(key), { valid: true, status: res.status });
    } catch (err) {
      setSubmitError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (check.isLoading) return <Loading label="Checking invitation" />;

  const header = (index: string, title: string) => (
    <header className="border-b border-ink pb-5">
      <div className="micro mb-2 text-ink-3">{index}</div>
      <h1 className="font-serif text-headline text-ink">{title}</h1>
    </header>
  );

  if (check.isError || !check.data?.valid) {
    return (
      <div className="flex flex-col gap-6">
        {header("Invitation", "This invitation is not valid.")}
        <p className="text-body text-ink-2">
          The link or key may be mistyped, or it may have been replaced. Ask the person who shared it for a current invitation.
        </p>
        <KeyEntry />
      </div>
    );
  }

  const status = check.data.status;
  return (
    <div className="flex flex-col gap-6">
      <LiveAnnouncer message={status === "none" ? "" : `Access request ${status}`} />
      {status === "none" && (
        <>
          {header("Invitation · valid", "Request access to a workspace")}
          <p className="text-body text-ink-2">
            This invitation lets you ask the workspace Owner for access. Nothing is shared with you until the Owner approves your request.
            If approved, you will be a Regular User with read-only access.
          </p>
          <form onSubmit={requestAccess} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={msgId} className="micro text-ink-2">Message to the Owner (optional)</label>
              <textarea
                id={msgId}
                value={message}
                maxLength={500}
                onChange={(e) => setMessage(e.target.value)}
                rows={3}
                className="rounded-ctl border border-rule-strong bg-sheet px-3 py-2 text-body hover:border-ink focus:border-ink focus:outline-2 focus:outline-offset-0 focus:outline-ink"
              />
              <span className="font-mono text-micro text-ink-3">{message.length} / 500</span>
            </div>
            {submitError && <Notice tone="write" role="alert" title="Your request was not submitted.">{submitError}</Notice>}
            <div><Button type="submit" variant="primary" disabled={submitting}>{submitting ? "Sending request…" : "Request access"}</Button></div>
          </form>
        </>
      )}
      {status === "pending" && (
        <>
          {header("Access request · pending", "Awaiting owner approval")}
          <p className="flex items-center gap-2 font-mono text-micro tracking-[0.06em] text-warn uppercase"><Glyph glyph="half" /> Pending</p>
          <p className="text-body text-ink-2">Your request has been sent. You have no access to workspace data until the Owner approves it. Check back on this page for the decision.</p>
          <div><Button variant="secondary" onClick={() => check.refetch()} disabled={check.isFetching}>{check.isFetching ? "Checking…" : "Check status"}</Button></div>
        </>
      )}
      {status === "approved" && (
        <>
          {header("Access request · approved", "Access granted")}
          <p className="flex items-center gap-2 font-mono text-micro tracking-[0.06em] text-ok uppercase"><Glyph glyph="solid" /> Approved</p>
          <p className="text-body text-ink-2">You are now a Regular User of this workspace. It appears in your workspace list after you sign in.</p>
          {services.mode === "mock" && <p className="text-compact text-ink-3">Simulated: switch to the Regular persona to explore member access.</p>}
        </>
      )}
      {status === "rejected" && (
        <>
          {header("Access request · not approved", "Request was not approved")}
          <p className="flex items-center gap-2 font-mono text-micro tracking-[0.06em] text-ink-2 uppercase"><Glyph glyph="cross" /> Rejected</p>
          <p className="text-body text-ink-2">You have no access to this workspace. You may submit a new request with a valid invitation, subject to rate limits.</p>
        </>
      )}
    </div>
  );
}
