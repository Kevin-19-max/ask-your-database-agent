import { useId, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useApp } from "../services/context";
import { qk } from "../hooks/queryKeys";
import { usePreferences, useSavePreferences } from "../hooks/usePreferences";
import { useCurrentWorkspace } from "../hooks/useWorkspace";
import { errorMessage, isServiceError } from "../services/contracts/errors";
import { Button, ButtonLink } from "../components/ui/Button";
import { Field } from "../components/ui/Field";
import { Notice } from "../components/ui/Feedback";
import { PageHeader, SectionHeading } from "../components/ui/misc";
import { DemoGuide } from "../components/layout/DemoGuide";

function RenameWorkspace({ currentName }: { readonly currentName: string }) {
  const { services, workspaceId } = useApp();
  const client = useQueryClient();
  const [name, setName] = useState(currentName);
  const [state, setState] = useState<{ busy: boolean; error?: string; field?: string; ok?: boolean }>({ busy: false });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!workspaceId) return;
    setState({ busy: true });
    try {
      await services.workspaces.renameWorkspace(workspaceId, name);
      setState({ busy: false, ok: true });
      client.invalidateQueries({ queryKey: qk.workspace(workspaceId) });
      client.invalidateQueries({ queryKey: qk.connectionLine(workspaceId) });
      client.invalidateQueries({ queryKey: qk.workspaces() });
    } catch (err) {
      setState({ busy: false, error: errorMessage(err), field: isServiceError(err) ? err.fieldErrors?.name : undefined });
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-start">
      <Field label="Workspace name" value={name} onChange={(e) => { setName(e.target.value); setState({ busy: false }); }} className="flex-1" maxLength={80} error={state.field} />
      <Button type="submit" variant="secondary" className="sm:mt-[22px]" disabled={state.busy || name.trim() === currentName}>{state.busy ? "Saving…" : "Rename"}</Button>
      <div aria-live="polite" className="sr-only">{state.ok ? "Workspace renamed" : ""}</div>
      {state.error && !state.field && <Notice tone="write" role="alert" title="Not renamed.">{state.error}</Notice>}
    </form>
  );
}

export function SettingsPage() {
  const { services } = useApp();
  const ws = useCurrentWorkspace();
  const prefs = usePreferences();
  const save = useSavePreferences();
  const densityId = useId();
  const timeId = useId();
  const user = services.session.user;

  return (
    <div className="flex flex-col gap-10">
      <PageHeader index="06 · Settings" title="Preferences" />

      <section aria-labelledby="profile-h" className="flex flex-col gap-4">
        <SectionHeading id="profile-h" index="01" title="Profile" />
        <dl className="grid gap-4 sm:grid-cols-3">
          <div><dt className="micro text-ink-3">Name</dt><dd className="text-body text-ink">{user.name}</dd></div>
          <div><dt className="micro text-ink-3">Email</dt><dd className="font-mono text-compact text-ink">{user.email}</dd></div>
          <div><dt className="micro text-ink-3">Role here</dt><dd className="text-body text-ink">{ws.data?.myRole === "owner" ? "Owner" : "Regular user"}</dd></div>
        </dl>
      </section>

      {services.capabilities.workspaceRename && ws.data?.myRole === "owner" && (
        <section aria-labelledby="ws-h" className="flex flex-col gap-4">
          <SectionHeading id="ws-h" index="02" title="Workspace" />
          <RenameWorkspace key={ws.data.id} currentName={ws.data.name} />
          <p className="text-compact text-ink-2">
            Database connection settings live on the <ButtonLink to="/connection" variant="ghost" size="sm" className="px-1 underline underline-offset-2">Connection page</ButtonLink>.
          </p>
        </section>
      )}

      <section aria-labelledby="display-h" className="flex flex-col gap-5">
        <SectionHeading id="display-h" index="03" title="Display" />
        <fieldset className="flex flex-col gap-2">
          <legend id={densityId} className="micro mb-1 text-ink-2">Table density</legend>
          <div className="flex flex-wrap gap-4">
            {(["comfortable", "compact"] as const).map((d) => (
              <label key={d} className="flex items-center gap-2 text-body text-ink">
                <input type="radio" name="density" className="size-4 accent-ink" checked={prefs.tableDensity === d} onChange={() => save.mutate({ ...prefs, tableDensity: d })} />
                {d === "comfortable" ? "Comfortable" : "Compact"}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <legend id={timeId} className="micro mb-1 text-ink-2">Time display</legend>
          <div className="flex flex-wrap gap-4">
            {(["24h", "12h"] as const).map((t) => (
              <label key={t} className="flex items-center gap-2 text-body text-ink">
                <input type="radio" name="time" className="size-4 accent-ink" checked={prefs.timeFormat === t} onChange={() => save.mutate({ ...prefs, timeFormat: t })} />
                {t === "24h" ? "24-hour" : "12-hour"}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex items-start gap-3 text-body text-ink">
          <input type="checkbox" className="mt-1 size-4 accent-ink" checked={prefs.reduceMotion} onChange={(e) => save.mutate({ ...prefs, reduceMotion: e.target.checked })} />
          <span>
            Reduce motion
            <span className="block text-compact text-ink-3">Stops pulsing stage marks and progress animation. Your system setting is always respected.</span>
          </span>
        </label>
        {save.error && <Notice tone="write" role="alert" title="Preference not saved.">{errorMessage(save.error)}</Notice>}
      </section>

      {services.mode === "mock" && (
        <section aria-labelledby="demo-guide" className="flex flex-col gap-4">
          <SectionHeading id="demo-guide" index="04" title="Demo guide · simulated data" />
          <DemoGuide />
        </section>
      )}
    </div>
  );
}
