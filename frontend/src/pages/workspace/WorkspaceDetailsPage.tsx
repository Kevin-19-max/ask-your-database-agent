import { useServices } from "../../services/context";
import { useCurrentWorkspace } from "../../hooks/useWorkspace";
import { usePreferences } from "../../hooks/usePreferences";
import { formatTimestamp } from "../../utils/format";
import { ErrorNotice, Loading } from "../../components/ui/Feedback";
import { SectionHeading } from "../../components/ui/misc";

function permissions(writes: boolean): ReadonlyArray<readonly [string, string, string]> {
  return [
    ["Ask questions that read data (SELECT)", "Yes", "Yes"],
    ["Change data (INSERT, UPDATE, DELETE)", writes ? "After preview and confirmation" : "No", "No"],
    ["Schema changes (DDL) and other statements", "No", "No"],
    ["View own history", "Yes", "Yes"],
    ["View other members’ history", "Yes, this workspace", "No"],
    [writes ? "Manage connection, members and invitations" : "View members and decide access requests", "Yes", "No"],
  ];
}

export function WorkspaceDetailsPage() {
  const { capabilities } = useServices();
  const ws = useCurrentWorkspace();
  const prefs = usePreferences();
  if (ws.isLoading) return <Loading label="Loading workspace" />;
  if (ws.isError) return <ErrorNotice error={ws.error} />;
  const w = ws.data;
  if (!w) return null;
  const isOwner = w.myRole === "owner";

  return (
    <div className="flex flex-col gap-10">
      <section aria-labelledby="details-h" className="flex flex-col gap-4">
        <SectionHeading id="details-h" index="01" title="Details" />
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          <div><dt className="micro text-ink-3">Name</dt><dd className="text-body text-ink">{w.name}</dd></div>
          <div><dt className="micro text-ink-3">Workspace ID</dt><dd className="font-mono text-compact text-ink">{w.id}</dd></div>
          <div><dt className="micro text-ink-3">Your role</dt><dd className="text-body font-medium text-ink">{isOwner ? "Owner" : "Regular user"}</dd></div>
          <div><dt className="micro text-ink-3">State</dt><dd className="text-body text-ink">{w.state === "active" ? "Active" : "Pending connection"}</dd></div>
          {w.memberSince && <div><dt className="micro text-ink-3">Member since</dt><dd className="font-mono text-compact text-ink">{formatTimestamp(w.memberSince, prefs.timeFormat === "12h")}</dd></div>}
        </dl>
      </section>

      <section aria-labelledby="perm-h" className="flex flex-col gap-4">
        <SectionHeading id="perm-h" index="02" title="Role permissions" aside="Enforced by the backend" />
        <div className="relative overflow-x-auto border-y border-ink" role="region" aria-label="Role permissions" tabIndex={0}>
          <table className="w-full min-w-[560px] border-collapse text-compact">
            <thead className="bg-well">
              <tr>
                <th scope="col" className="border-b border-ink px-3 py-2 text-left font-mono text-micro font-normal tracking-[0.06em] text-ink-3 uppercase">Action</th>
                <th scope="col" className="border-b border-ink px-3 py-2 text-left font-mono text-micro font-normal tracking-[0.06em] text-ink-3 uppercase">Owner{isOwner && " (you)"}</th>
                <th scope="col" className="border-b border-ink px-3 py-2 text-left font-mono text-micro font-normal tracking-[0.06em] text-ink-3 uppercase">Regular user{!isOwner && " (you)"}</th>
              </tr>
            </thead>
            <tbody>
              {permissions(capabilities.writes).map(([a, o, r]) => (
                <tr key={a} className="border-b border-rule last:border-b-0">
                  <th scope="row" className="px-3 py-2 text-left font-normal text-ink">{a}</th>
                  <td className={isOwner ? "px-3 py-2 font-medium text-ink" : "px-3 py-2 text-ink-2"}>{o}</td>
                  <td className={!isOwner ? "px-3 py-2 font-medium text-ink" : "px-3 py-2 text-ink-2"}>{r}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
