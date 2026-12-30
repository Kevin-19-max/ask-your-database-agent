import { useState } from "react";
import type { Member } from "../../types/domain";
import { useMembers, useRemoveMember } from "../../hooks/useMembership";
import { usePreferences } from "../../hooks/usePreferences";
import { useApp } from "../../services/context";
import { errorMessage } from "../../services/contracts/errors";
import { formatShortTime } from "../../utils/format";
import { Button } from "../../components/ui/Button";
import { Dialog } from "../../components/ui/Dialog";
import { EmptyState, ErrorNotice, Loading, Notice } from "../../components/ui/Feedback";
import { SectionHeading } from "../../components/ui/misc";

const th = "border-b border-ink px-3 py-2 text-left font-mono text-micro font-normal tracking-[0.06em] text-ink-3 uppercase";

export function MembersPage() {
  const { services } = useApp();
  const { memberRemoval } = services.capabilities;
  const prefs = usePreferences();
  const members = useMembers();
  const remove = useRemoveMember();
  const [target, setTarget] = useState<Member | null>(null);
  const [removed, setRemoved] = useState<string | null>(null);

  if (members.isLoading) return <Loading label="Loading members" />;
  if (members.isError) return <ErrorNotice error={members.error} />;
  const list = members.data ?? [];

  return (
    <section aria-labelledby="members-h" className="flex flex-col gap-4">
      <SectionHeading id="members-h" title="Members" aside={`${list.length} active`} />
      {removed && <Notice tone="ok" role="status" title={`${removed} was removed.`}>They lose access on their next request.</Notice>}
      {list.length <= 1 && <EmptyState title="Only you so far.">Review and approve access requests to add members.</EmptyState>}
      {list.length > 0 && (
        <div className="relative overflow-x-auto border-y border-ink bg-sheet" role="region" aria-label="Members" tabIndex={0}>
          <table className="w-full min-w-[640px] border-collapse text-compact">
            <thead className="bg-well">
              <tr>
                <th scope="col" className={th}>Name</th>
                <th scope="col" className={th}>Email</th>
                <th scope="col" className={th}>Role</th>
                <th scope="col" className={th}>Joined</th>
                <th scope="col" className={th}>Status</th>
                {memberRemoval && <th scope="col" className={th}><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody>
              {list.map((m) => {
                const isSelf = m.user.id === services.session.user.id;
                return (
                  <tr key={m.id} className="border-b border-rule last:border-b-0">
                    <th scope="row" className="px-3 py-2.5 text-left font-medium text-ink">{m.user.name}{isSelf && <span className="micro ml-2 text-ink-3">You</span>}</th>
                    <td className="px-3 py-2.5 font-mono text-micro text-ink-2">{m.user.email}</td>
                    <td className="px-3 py-2.5 text-ink">{m.role === "owner" ? "Owner" : "Regular user"}</td>
                    <td className="px-3 py-2.5 font-mono text-micro text-ink-2">{formatShortTime(m.joinedAt, prefs.timeFormat === "12h")}</td>
                    <td className="px-3 py-2.5 font-mono text-micro text-ok uppercase">{m.status}</td>
                    {memberRemoval && <td className="px-3 py-2.5 text-right">
                      {m.role === "owner" ? (
                        <span className="text-compact text-ink-3">Cannot be removed</span>
                      ) : (
                        <Button variant="ghost" size="sm" className="text-write hover:text-write" onClick={() => { remove.reset(); setTarget(m); }}>
                          Remove<span className="sr-only"> {m.user.name}</span>
                        </Button>
                      )}
                    </td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Dialog
        open={target !== null}
        onClose={() => !remove.isPending && setTarget(null)}
        dismissible={!remove.isPending}
        tone="write"
        eyebrow="Remove member"
        title={`Remove ${target?.user.name ?? ""}?`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setTarget(null)} disabled={remove.isPending} data-autofocus>Keep member</Button>
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() => target && remove.mutate(target.id, { onSuccess: () => { setRemoved(target.user.name); setTarget(null); } })}
            >
              {remove.isPending ? "Removing…" : "Remove member"}
            </Button>
          </>
        }
      >
        <p className="text-body text-ink">
          {target?.user.name} will lose access to this workspace, its data and their history on their next request. They can request access again only with a valid invitation.
        </p>
        {remove.error && <Notice tone="write" role="alert" className="mt-3" title="The member was not removed.">{errorMessage(remove.error)}</Notice>}
      </Dialog>
    </section>
  );
}
