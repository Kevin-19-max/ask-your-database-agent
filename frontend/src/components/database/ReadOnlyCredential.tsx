import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import type { ConnectionDetails, TestConnectionResult } from "../../types/domain";
import { useApp } from "../../services/context";
import { errorMessage } from "../../services/contracts/errors";
import { qk } from "../../hooks/queryKeys";
import { CONNECTION_ERROR_LABEL } from "../../utils/constants";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field } from "../ui/Field";
import { Notice } from "../ui/Feedback";
import { Glyph } from "../ui/StatusMark";
import { PasswordField } from "./PasswordField";
import { fingerprint, readOnlySchema, type ReadOnlyFormValues } from "./connectionSchema";

/**
 * Dedicated read-only credential for Regular User queries (SRS FR-105–111),
 * plus the explicit, weaker fallback opt-in. A failing dedicated credential
 * never falls back silently — that is enforced by the backend; the UI says so.
 */
export function ReadOnlyCredential({ details }: { readonly details: ConnectionDetails }) {
  const { services, workspaceId } = useApp();
  const client = useQueryClient();
  const ws = workspaceId ?? "";
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<"test" | "save" | "remove" | "optin" | null>(null);
  const [test, setTest] = useState<{ fp: string; result: TestConnectionResult } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [optInDialog, setOptInDialog] = useState(false);
  const [optInAck, setOptInAck] = useState(false);

  const form = useForm<ReadOnlyFormValues>({ resolver: zodResolver(readOnlySchema()), mode: "onTouched", defaultValues: { username: "", password: "" } });
  const values = useWatch({ control: form.control });
  const fp = fingerprint([values.username ?? "", values.password ?? ""]);
  const testCurrent = test?.fp === fp ? test : null;

  const apply = (next: ConnectionDetails) => {
    client.setQueryData(qk.connection(ws), next);
    client.invalidateQueries({ queryKey: qk.connectionLine(ws) });
  };

  const run = async (kind: NonNullable<typeof busy>, fn: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const onTest = form.handleSubmit((v) =>
    run("test", async () => setTest({ fp, result: await services.connection.testReadOnly(ws, v) })),
  );
  const onSave = form.handleSubmit((v) =>
    run("save", async () => {
      const next = await services.connection.saveReadOnly(ws, v);
      form.reset({ username: "", password: "" });
      setTest(null);
      setEditing(false);
      apply(next);
    }),
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-rule bg-sheet px-4 py-3">
        <span className="flex items-center gap-2 text-body text-ink">
          <Glyph glyph={details.readOnlyCredentialConfigured ? "solid" : "hollow"} className={details.readOnlyCredentialConfigured ? "text-ok" : "text-ink-3"} />
          {details.readOnlyCredentialConfigured ? "Dedicated read-only credential configured" : "No read-only credential configured"}
        </span>
        <div className="flex gap-2">
          {details.readOnlyCredentialConfigured && !editing && (
            <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => run("remove", async () => apply(await services.connection.removeReadOnly(ws)))}>
              {busy === "remove" ? "Removing…" : "Remove"}
            </Button>
          )}
          {!editing && (
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
              {details.readOnlyCredentialConfigured ? "Replace credential" : "Add credential"}
            </Button>
          )}
        </div>
      </div>

      <p className="max-w-2xl text-compact text-ink-2">
        Regular User questions use this credential in read-only transactions. If it stops working, their questions fail — the Owner
        credential is never used as a silent fallback. The role must hold no INSERT, UPDATE, DELETE or TRUNCATE privilege.
      </p>

      {editing && (
        <form onSubmit={onSave} noValidate className="flex flex-col gap-4 border-l-2 border-ink pl-4" aria-label="Read-only credential">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Read-only username" mono autoComplete="off" spellCheck={false} {...form.register("username")} error={form.formState.errors.username?.message} />
            <PasswordField label="Read-only password" {...form.register("password")} error={form.formState.errors.password?.message} hint="Not stored in this browser." />
          </div>
          {testCurrent && (testCurrent.result.ok
            ? <Notice tone="ok" title="Read-only credential test passed." label="Test passed">{testCurrent.result.message}</Notice>
            : <Notice tone="write" title={CONNECTION_ERROR_LABEL[testCurrent.result.category ?? "other"]} label="Test failed">{testCurrent.result.message}</Notice>)}
          {test && !testCurrent && <p className="text-compact text-warn">Values changed since the last test. Test again before saving.</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => { form.reset({ username: "", password: "" }); setTest(null); setEditing(false); }}>Cancel</Button>
            <Button variant="secondary" onClick={onTest} disabled={busy !== null}>{busy === "test" ? "Testing…" : "Test credential"}</Button>
            <Button type="submit" variant="primary" disabled={testCurrent?.result.ok !== true || busy !== null}>{busy === "save" ? "Saving…" : "Save credential"}</Button>
          </div>
        </form>
      )}

      {error && <Notice tone="write" role="alert" title="The change was not applied.">{error}</Notice>}

      {!details.readOnlyCredentialConfigured && (
        <div className="border-t border-rule pt-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="max-w-2xl">
              <h3 className="text-body font-medium text-ink">Fallback: Owner credential in read-only transactions</h3>
              <p className="mt-1 text-compact text-ink-2">
                {details.fallbackOptIn
                  ? "Enabled. Regular User questions run with your credential inside READ ONLY transactions."
                  : "Disabled. Without a read-only credential, Regular User questions are refused."}
              </p>
            </div>
            {details.fallbackOptIn ? (
              <Button variant="secondary" size="sm" disabled={busy !== null} onClick={() => run("optin", async () => apply(await services.connection.setFallbackOptIn(ws, false)))}>
                {busy === "optin" ? "Disabling…" : "Disable fallback"}
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => { setOptInAck(false); setOptInDialog(true); }}>
                Enable fallback…
              </Button>
            )}
          </div>
          {details.fallbackOptIn && (
            <Notice tone="warn" className="mt-3" title="Reduced protection is active.">
              Members’ queries rely on validation and READ ONLY transactions only. Add a dedicated read-only credential to restore database-level protection.
            </Notice>
          )}
        </div>
      )}

      <Dialog
        open={optInDialog}
        onClose={() => setOptInDialog(false)}
        title="Enable weaker fallback?"
        eyebrow="Reduced protection"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOptInDialog(false)}>Keep disabled</Button>
            <Button
              variant="ink"
              disabled={!optInAck || busy !== null}
              onClick={() => run("optin", async () => { apply(await services.connection.setFallbackOptIn(ws, true)); setOptInDialog(false); })}
            >
              {busy === "optin" ? "Enabling…" : "Enable fallback"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-body text-ink">
          <p>Regular User questions will run with <strong>your Owner credential</strong>, inside READ ONLY transactions with full validation.</p>
          <p className="text-compact text-ink-2">
            This removes the database-level safeguard a dedicated read-only role provides. The opt-in is recorded, and adding or removing a read-only credential switches it off.
          </p>
          <label className="flex items-start gap-3">
            <input type="checkbox" className="mt-1 size-4 accent-ink" checked={optInAck} onChange={(e) => setOptInAck(e.target.checked)} data-autofocus />
            <span>I understand that protection is weaker under this fallback.</span>
          </label>
        </div>
      </Dialog>
    </div>
  );
}
