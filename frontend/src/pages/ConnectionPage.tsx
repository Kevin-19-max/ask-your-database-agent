import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../services/context";
import { qk } from "../hooks/queryKeys";
import { usePreferences } from "../hooks/usePreferences";
import { useConnectionLine, useCurrentWorkspace } from "../hooks/useWorkspace";
import { errorMessage } from "../services/contracts/errors";
import { CONNECTION_ERROR_LABEL, CONNECTION_STATUS_LABEL } from "../utils/constants";
import { formatTimestamp } from "../utils/format";
import { ConnectionForm } from "../components/database/ConnectionForm";
import { ReadOnlyCredential } from "../components/database/ReadOnlyCredential";
import { ErrorNotice, Loading, Notice } from "../components/ui/Feedback";
import { MetaItem, PageHeader, SectionHeading } from "../components/ui/misc";
import { Button } from "../components/ui/Button";

function OwnerConnection() {
  const { services, workspaceId } = useApp();
  const client = useQueryClient();
  const prefs = usePreferences();
  const ws = workspaceId ?? "";
  const details = useQuery({ queryKey: qk.connection(ws), queryFn: () => services.connection.getDetails(ws), enabled: Boolean(workspaceId) });
  const [retest, setRetest] = useState<{ busy: boolean; message?: string; ok?: boolean }>({ busy: false });

  if (details.isLoading) return <Loading label="Reading connection" />;
  if (details.isError) return <ErrorNotice error={details.error} />;
  const d = details.data;
  if (!d) return null;

  const onRetest = async () => {
    setRetest({ busy: true });
    try {
      const r = await services.connection.retest(ws);
      setRetest({ busy: false, ok: r.ok, message: r.message });
      client.invalidateQueries({ queryKey: qk.connection(ws) });
    } catch (e) {
      setRetest({ busy: false, ok: false, message: errorMessage(e) });
    }
  };

  return (
    <>
      <section aria-labelledby="status-h" className="flex flex-col gap-3">
        <SectionHeading id="status-h" index="01" title="Status" />
        <div className="flex flex-wrap items-end justify-between gap-4">
          <dl className="flex flex-wrap gap-x-8 gap-y-3">
            <MetaItem label="State">{CONNECTION_STATUS_LABEL[d.status]}</MetaItem>
            {d.host && <MetaItem label="Host">{d.host}:{d.port}</MetaItem>}
            {d.database && <MetaItem label="Database">{d.database}</MetaItem>}
            {d.username && <MetaItem label="Role">{d.username}</MetaItem>}
            <MetaItem label="Last check">{d.lastCheckedAt ? formatTimestamp(d.lastCheckedAt, prefs.timeFormat === "12h") : "Never"}</MetaItem>
            {d.lastErrorCategory && <MetaItem label="Last error">{CONNECTION_ERROR_LABEL[d.lastErrorCategory]}</MetaItem>}
          </dl>
          {d.status !== "not_configured" && (
            <Button variant="secondary" size="sm" onClick={onRetest} disabled={retest.busy}>{retest.busy ? "Retesting…" : "Retest connection"}</Button>
          )}
        </div>
        {retest.message && (
          <div aria-live="polite">
            <Notice tone={retest.ok ? "ok" : "write"} title={retest.ok ? "Connection check passed." : "Connection check failed."}>{retest.message}</Notice>
          </div>
        )}
      </section>

      <section aria-labelledby="form-h" className="flex flex-col gap-4">
        <SectionHeading id="form-h" index="02" title={d.status === "not_configured" ? "Connect PostgreSQL" : "Owner credential"} aside="PostgreSQL only" />
        <p className="max-w-2xl text-compact text-ink-2">
          Use a dedicated, least-privilege role rather than a superuser. Superuser roles and internal network destinations are refused.
          {services.mode === "mock" && " In this simulated build, tests are deterministic and no database is contacted."}
        </p>
        <ConnectionForm key={ws} details={d} />
      </section>

      {d.status !== "not_configured" && (
        <section aria-labelledby="ro-h" className="flex flex-col gap-4">
          <SectionHeading id="ro-h" index="03" title="Regular User read-only credential" aside="Preferred in production" />
          <ReadOnlyCredential key={ws} details={d} />
        </section>
      )}
    </>
  );
}

function MemberConnection() {
  const { services } = useApp();
  const line = useConnectionLine();
  if (line.isLoading) return <Loading label="Reading connection" />;
  if (line.isError) return <ErrorNotice error={line.error} />;
  const d = line.data;
  if (!d) return null;
  return (
    <section aria-labelledby="status-h" className="flex flex-col gap-4">
      <SectionHeading id="status-h" index="01" title="Status" />
      <dl className="flex flex-wrap gap-x-8 gap-y-3">
        <MetaItem label="State">{CONNECTION_STATUS_LABEL[d.status]}</MetaItem>
        {d.databaseLabel && <MetaItem label="Database">{d.databaseLabel}</MetaItem>}
        <MetaItem label="Your access">Read only</MetaItem>
      </dl>
      <p className="max-w-2xl text-compact text-ink-2">
        {services.capabilities.connectionManagement
          ? "Connection settings and credentials are managed by the workspace Owner and are not visible to members."
          : "The backend configures one read-only database for this workspace."}
        {d.status !== "connected" && " Contact the Owner if questions cannot be submitted."}
      </p>
    </section>
  );
}

export function ConnectionPage() {
  const { services } = useApp();
  const ws = useCurrentWorkspace();
  if (ws.isLoading) return <Loading label="Opening connection" />;
  if (ws.isError) return <ErrorNotice error={ws.error} />;
  const canManage = services.capabilities.connectionManagement && ws.data?.myRole === "owner";
  return (
    <div className="flex flex-col gap-10">
      <PageHeader index="04 · Connection" title="Database connection">
        {canManage ? "Connect, test and manage the PostgreSQL database this workspace queries." : "The status of the database this workspace queries."}
      </PageHeader>
      {canManage ? <OwnerConnection /> : <MemberConnection />}
    </div>
  );
}
