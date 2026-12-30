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
import { Field } from "../ui/Field";
import { Notice } from "../ui/Feedback";
import { Glyph } from "../ui/StatusMark";
import { PasswordField } from "./PasswordField";
import { connectionSchema, fingerprint, type ConnectionFormValues } from "./connectionSchema";

/**
 * Owner connection form. Test and Save are separate; Save is enabled only
 * when the current values match a passed test. Credential calls go straight
 * to the service (not through cached mutations) and the password is cleared
 * from the form after saving. Nothing is written to browser storage.
 */
export function ConnectionForm({ details }: { readonly details: ConnectionDetails }) {
  const { services, workspaceId } = useApp();
  const client = useQueryClient();
  const ws = workspaceId ?? "";
  const hasStored = details.hasStoredPassword;
  const [replacing, setReplacing] = useState(!hasStored);
  const requirePassword = !hasStored || replacing;

  const form = useForm<ConnectionFormValues>({
    // The password requirement depends on `replacing`, so it is checked in
    // `withPassword` rather than by a resolver fixed at mount time.
    resolver: zodResolver(connectionSchema(false)),
    mode: "onTouched",
    defaultValues: {
      host: details.host ?? "",
      port: String(details.port ?? 5432),
      database: details.database ?? "",
      username: details.username ?? "",
      password: "",
    },
  });
  const { register, handleSubmit, formState: { errors }, control } = form;
  const values = useWatch({ control });
  const currentFp = fingerprint([values.host ?? "", values.port ?? "", values.database ?? "", values.username ?? "", values.password ?? "", String(requirePassword)]);

  const [test, setTest] = useState<{ fp: string; result: TestConnectionResult } | null>(null);
  const [busy, setBusy] = useState<"test" | "save" | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const testCurrent = test?.fp === currentFp ? test : null;
  const canSave = testCurrent?.result.ok === true && busy === null;

  const toInput = (v: ConnectionFormValues) => ({
    host: v.host,
    port: Number(v.port),
    database: v.database,
    username: v.username,
    // Empty password means "keep the stored password" for an existing connection.
    password: requirePassword ? v.password : "",
  });

  const withPassword = (fn: (v: ConnectionFormValues) => Promise<void>) => async (v: ConnectionFormValues) => {
    if (requirePassword && v.password.length === 0) {
      form.setError("password", { message: hasStored ? "Enter the new password." : "Password is required for a new connection." }, { shouldFocus: true });
      return;
    }
    await fn(v);
  };

  const onTest = handleSubmit(withPassword(async (v) => {
    setBusy("test");
    setSaveError(null);
    setSaved(false);
    try {
      const result = await services.connection.test(ws, toInput(v));
      setTest({ fp: currentFp, result });
    } catch (e) {
      setTest({ fp: currentFp, result: { ok: false, category: "other", message: errorMessage(e) } });
    } finally {
      setBusy(null);
    }
  }));

  const onSave = handleSubmit(withPassword(async (v) => {
    if (!canSave) return;
    setBusy("save");
    setSaveError(null);
    try {
      const next = await services.connection.save(ws, toInput(v));
      form.reset({ host: next.host ?? "", port: String(next.port ?? 5432), database: next.database ?? "", username: next.username ?? "", password: "" });
      setReplacing(false);
      setTest(null);
      setSaved(true);
      client.setQueryData(qk.connection(ws), next);
      await Promise.all([
        client.invalidateQueries({ queryKey: qk.connectionLine(ws) }),
        client.invalidateQueries({ queryKey: qk.workspace(ws) }),
        client.invalidateQueries({ queryKey: qk.workspaces() }),
      ]);
    } catch (e) {
      setSaveError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }));

  return (
    <form onSubmit={onSave} noValidate className="flex flex-col gap-5" aria-label="PostgreSQL connection">
      <div className="grid gap-4 sm:grid-cols-6">
        <Field label="Host" mono className="sm:col-span-4" autoComplete="off" spellCheck={false} {...register("host")} error={errors.host?.message} hint="Host name or IP address only." />
        <Field label="Port" mono inputMode="numeric" className="sm:col-span-2" {...register("port")} error={errors.port?.message} />
        <Field label="Database" mono className="sm:col-span-3" autoComplete="off" spellCheck={false} {...register("database")} error={errors.database?.message} />
        <Field label="Username" mono className="sm:col-span-3" autoComplete="off" spellCheck={false} {...register("username")} error={errors.username?.message} hint="Must not be a superuser role." />
        <div className="sm:col-span-6">
          {requirePassword ? (
            <PasswordField
              label={hasStored ? "New password" : "Password"}
              {...register("password")}
              error={errors.password?.message}
              hint="Never shown again after saving. Not stored in this browser."
            />
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 border border-rule bg-paper px-3 py-2.5">
              <span className="flex items-center gap-2 text-compact text-ink">
                <Glyph glyph="solid" className="text-ok" />
                <span>
                  Password stored
                  {services.mode === "mock" && <span className="text-ink-3"> — simulated; no password was actually stored</span>}
                </span>
              </span>
              <Button variant="secondary" size="sm" onClick={() => setReplacing(true)}>
                Replace password
              </Button>
            </div>
          )}
        </div>
      </div>

      <div aria-live="polite" className="flex flex-col gap-2">
        {testCurrent && (
          testCurrent.result.ok ? (
            <Notice tone="ok" title="Connection test passed." label="Test passed">{testCurrent.result.message}</Notice>
          ) : (
            <Notice tone="write" title={CONNECTION_ERROR_LABEL[testCurrent.result.category ?? "other"]} label="Test failed">
              {testCurrent.result.message} Nothing was saved.
            </Notice>
          )
        )}
        {test && !testCurrent && <p className="text-compact text-warn">Values changed since the last test. Test again before saving.</p>}
        {saveError && <Notice tone="write" role="alert" title="The connection was not saved.">{saveError}</Notice>}
        {saved && (
          <Notice tone="ok" title="Connection saved." label="Saved">
            {services.mode === "mock" ? "Simulated save — no database was contacted and no password was stored." : "The workspace now uses this connection."}
          </Notice>
        )}
      </div>

      <div className="flex flex-col-reverse gap-2 border-t border-rule pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-compact text-ink-3">Saving is enabled only after the current values pass a test.</p>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={onTest} disabled={busy !== null}>
            {busy === "test" ? "Testing…" : "Test connection"}
          </Button>
          <Button type="submit" variant="primary" disabled={!canSave}>
            {busy === "save" ? "Saving…" : "Save connection"}
          </Button>
        </div>
      </div>
    </form>
  );
}
