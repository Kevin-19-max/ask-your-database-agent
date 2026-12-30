import { useServices } from "../../services/context";
import { NavLink, Outlet } from "react-router-dom";
import { useCurrentWorkspace } from "../../hooks/useWorkspace";
import { cn } from "../../utils/cn";
import { PageHeader } from "../../components/ui/misc";

const TABS = [
  { to: "/workspace", label: "Details", end: true, ownerOnly: false },
  { to: "/workspace/members", label: "Members", ownerOnly: true },
  { to: "/workspace/requests", label: "Access requests", ownerOnly: true },
  { to: "/workspace/invitations", label: "Invitations", ownerOnly: true },
] as const;

export function WorkspaceLayout() {
  const { invitations } = useServices().capabilities;
  const ws = useCurrentWorkspace();
  const isOwner = ws.data?.myRole === "owner";
  return (
    <div className="flex flex-col gap-8">
      <PageHeader index="05 · Workspace" title={ws.data?.name ?? "Workspace"}>
        {isOwner ? "Workspace details, members and access requests." : "Details of this workspace and your role in it."}
      </PageHeader>
      {isOwner && (
        <nav aria-label="Workspace sections" className="relative -mt-4 overflow-x-auto border-b border-rule">
          <ul className="flex min-w-max">
            {TABS.filter((t) => invitations || t.to !== "/workspace/invitations").map((t) => (
              <li key={t.to}>
                <NavLink
                  to={t.to}
                  end={"end" in t ? t.end : false}
                  className={({ isActive }) =>
                    cn(
                      "inline-flex h-11 items-center border-b-2 px-4 text-compact",
                      isActive ? "border-ink font-medium text-ink" : "border-transparent text-ink-2 hover:border-rule-strong hover:text-ink",
                    )
                  }
                >
                  {t.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <Outlet />
    </div>
  );
}
