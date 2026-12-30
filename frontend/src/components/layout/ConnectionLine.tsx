import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useConnectionLine } from "../../hooks/useWorkspace";
import { useApp } from "../../services/context";
import { CONNECTION_STATUS_LABEL } from "../../utils/constants";
import { cn } from "../../utils/cn";
import { Glyph } from "../ui/StatusMark";
import { SimulatedBadge } from "./DemoControls";
import type { ConnectionStatus } from "../../types/domain";

const STATUS_GLYPH: Record<ConnectionStatus, { glyph: "solid" | "hollow" | "cross" | "signal" | "slash"; tone: string }> = {
  connected: { glyph: "solid", tone: "text-ok" },
  testing: { glyph: "signal", tone: "text-ink" },
  not_configured: { glyph: "hollow", tone: "text-ink-3" },
  failed: { glyph: "cross", tone: "text-write" },
  unavailable: { glyph: "cross", tone: "text-warn" },
};

function Seg({ label, children, className }: { readonly label: string; readonly children: ReactNode; readonly className?: string }) {
  return (
    <span className={cn("inline-flex min-w-0 items-baseline gap-1.5 whitespace-nowrap", className)}>
      <span className="text-ink-3">{label}</span>
      <span className="truncate text-ink">{children}</span>
    </span>
  );
}

/**
 * Persistent technical line identifying the database and access mode.
 * The service decides what may be disclosed (host is omitted for members).
 */
export function ConnectionLine() {
  const { services } = useApp();
  const { data, isLoading, isError } = useConnectionLine();
  const mock = services.mode === "mock";

  return (
    <div
      role="region"
      aria-label="Database connection"
      className="flex min-h-10 flex-wrap items-center gap-x-5 gap-y-1 border-b border-ink bg-sheet px-4 py-2 font-mono text-micro tracking-[0.06em] uppercase sm:px-6 lg:px-10"
    >
      {isLoading && <span className="text-ink-3">Reading connection…</span>}
      {isError && <span className="text-write">Connection status unavailable</span>}
      {data && (
        <>
          <Seg label="WS" className="hidden md:inline-flex">{data.workspaceName}</Seg>
          {(mock || data.databaseLabel) && <Seg label="DB">{data.databaseLabel ?? "—"}</Seg>}
          {data.host && <Seg label="Host" className="hidden xl:inline-flex">{data.host}</Seg>}
          <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap", STATUS_GLYPH[data.status].tone)}>
            <Glyph glyph={STATUS_GLYPH[data.status].glyph} />
            {CONNECTION_STATUS_LABEL[data.status]}
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 border px-1.5 py-px whitespace-nowrap",
              data.accessMode === "read_confirmed_write" ? "border-write text-write" : "border-ink-2 text-ink-2",
            )}
          >
            {data.accessMode === "read_confirmed_write" ? "Read + confirmed write" : "Read only"}
          </span>
          {data.status !== "connected" && data.accessMode === "read_confirmed_write" && (
            <Link to="/connection" className="text-ink underline underline-offset-2 hover:text-signal-deep">
              Set up connection
            </Link>
          )}
        </>
      )}
      {mock && <SimulatedBadge className="ml-auto" />}
    </div>
  );
}
