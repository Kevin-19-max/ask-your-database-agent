import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../../services/context";
import { useCurrentWorkspace } from "../../hooks/useWorkspace";
import { ErrorNotice, Loading } from "../ui/Feedback";
import { PageHeader } from "../ui/misc";

export function Unavailable({ title, children, nested = false }: { readonly title: string; readonly children?: ReactNode; readonly nested?: boolean }) {
  return (
    <div className="flex flex-col gap-6">
      {nested ? (
        <section className="border-t border-rule pt-5">
          <div className="micro mb-2 text-ink-3">Unavailable</div>
          <h2 className="font-serif text-panel text-ink">{title}</h2>
          {children && <p className="mt-2 max-w-2xl text-body text-ink-2">{children}</p>}
        </section>
      ) : (
        <PageHeader index="Unavailable" title={title}>
          {children}
        </PageHeader>
      )}
      <p className="text-body">
        <Link to="/" className="underline underline-offset-4 hover:text-signal-deep">
          Return to Desk
        </Link>
      </p>
    </div>
  );
}

/**
 * Renders children only for the Owner of the current workspace, as reported
 * by the service. This is a usability gate; the backend enforces access.
 * Restricted children are not mounted, so they never fetch restricted data.
 */
export function OwnerOnly({ children, title = "Owner access required" }: { readonly children: ReactNode; readonly title?: string }) {
  const { workspaceId } = useApp();
  const ws = useCurrentWorkspace();
  if (!workspaceId) return <Unavailable title="No workspace access" />;
  if (ws.isLoading) return <Loading label="Checking access" />;
  if (ws.isError) return <ErrorNotice error={ws.error} />;
  if (ws.data?.myRole !== "owner") {
    return (
      <Unavailable title={title} nested>
        This section is available to the workspace Owner only. Your role in this workspace does not include it.
      </Unavailable>
    );
  }
  return <>{children}</>;
}
