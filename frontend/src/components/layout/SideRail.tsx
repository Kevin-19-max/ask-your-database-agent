import { NavLink } from "react-router-dom";
import { useApp } from "../../services/context";
import { useCurrentWorkspace, useWorkspaces } from "../../hooks/useWorkspace";
import { cn } from "../../utils/cn";
import { NAV_ITEMS } from "./nav";
import { PersonaSwitcher } from "./DemoControls";

export function Brand({ compact = false }: { readonly compact?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span aria-hidden="true" className="grid size-7 shrink-0 grid-cols-2 grid-rows-2 gap-px border border-ink bg-ink">
        <span className="bg-signal" />
        <span className="bg-sheet" />
        <span className="bg-sheet" />
        <span className="bg-sheet" />
      </span>
      <span className="flex min-w-0 flex-col leading-none">
        <span className="truncate font-serif text-[17px] leading-5 text-ink">Ask Your Database</span>
        <span className={cn("micro truncate text-ink-3", compact && "hidden sm:block")}>Proof sheet</span>
      </span>
    </div>
  );
}

export function WorkspaceSwitcher() {
  const { services } = useApp();
  const { data: ws } = useCurrentWorkspace();
  if (services.mode === "mock") return <MockWorkspaceSwitcher />;
  return (
    <div className="flex flex-col gap-1.5">
      <span className="micro text-ink-3">Workspace</span>
      <span className="break-words font-serif text-panel text-ink">{ws?.name}</span>
    </div>
  );
}

function MockWorkspaceSwitcher() {
  const { workspaceId, setWorkspaceId } = useApp();
  const { data: list } = useWorkspaces();
  const { data: ws } = useCurrentWorkspace();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="ws-switch" className="micro text-ink-3">
        Workspace
      </label>
      <select
        id="ws-switch"
        value={workspaceId ?? ""}
        onChange={(e) => setWorkspaceId(e.target.value)}
        className="h-10 w-full rounded-ctl border border-rule-strong bg-sheet px-2 text-compact font-medium text-ink hover:border-ink"
      >
        {(list ?? []).map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
        {!list && workspaceId && <option value={workspaceId}>Loading…</option>}
      </select>
      {ws && (
        <span className="micro text-ink-3">
          Role · <span className="text-ink">{ws.myRole === "owner" ? "Owner" : "Regular user"}</span>
        </span>
      )}
    </div>
  );
}

export function NavList({ onNavigate }: { readonly onNavigate?: () => void }) {
  const { persona } = useApp();
  return (
    <ul className="flex flex-col">
      {NAV_ITEMS.filter((n) => n.roles.includes(persona)).map((n) => (
        <li key={n.to}>
          <NavLink
            to={n.to}
            end={n.end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                "group relative flex h-11 items-center gap-3 border-b border-rule pr-2 pl-4 text-body",
                isActive ? "bg-sheet font-medium text-ink" : "text-ink-2 hover:bg-sheet/70 hover:text-ink",
              )
            }
          >
            {({ isActive }) => (
              <>
                <span aria-hidden="true" className={cn("absolute inset-y-0 left-0 w-1", isActive ? "bg-ink" : "bg-transparent group-hover:bg-rule-strong")} />
                <span className="micro w-5 text-ink-3">{n.index}</span>
                <span className="flex-1">{n.label}</span>
                {isActive && <span aria-hidden="true" className="size-2 bg-signal ring-1 ring-ink" />}
              </>
            )}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

export function SideRail() {
  return (
    <aside className="sticky top-0 hidden h-dvh w-[232px] shrink-0 flex-col border-r border-ink bg-paper lg:flex">
      <div className="border-b border-rule px-4 py-4">
        <Brand />
      </div>
      <div className="border-b border-rule px-4 py-4">
        <WorkspaceSwitcher />
      </div>
      <nav aria-label="Primary" className="flex-1 overflow-y-auto">
        <div className="micro px-4 pt-4 pb-2 text-ink-3">Index</div>
        <NavList />
      </nav>
      <div className="border-t border-rule px-4 py-4">
        <PersonaSwitcher />
      </div>
    </aside>
  );
}
