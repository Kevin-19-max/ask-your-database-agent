import type { ReactNode } from "react";
import { cn } from "../../utils/cn";

export function Skeleton({ className }: { readonly className?: string }) {
  return <div aria-hidden="true" className={cn("hatch-rule bg-well/60", className)} />;
}

export function Loading({ label = "Loading" }: { readonly label?: string }) {
  return (
    <div role="status" className="flex flex-col gap-3 py-6">
      <span className="micro text-ink-3">{label}…</span>
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-4 w-3/5" />
    </div>
  );
}

export function EmptyState({ title, children, action, index }: { readonly title: string; readonly children?: ReactNode; readonly action?: ReactNode; readonly index?: string }) {
  return (
    <div className="border-t border-rule py-10">
      {index && <div className="micro mb-2 text-ink-3">{index}</div>}
      <h3 className="font-serif text-panel text-ink">{title}</h3>
      {children && <div className="mt-2 max-w-prose text-body text-ink-2">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Notice({
  tone = "info",
  title,
  children,
  className,
  role,
  label,
}: {
  readonly tone?: "info" | "warn" | "write" | "ok";
  readonly title: string;
  readonly children?: ReactNode;
  readonly className?: string;
  readonly role?: "alert" | "status";
  readonly label?: string;
}) {
  const toneCls = {
    info: "border-info text-info",
    warn: "border-warn text-warn",
    write: "border-write text-write",
    ok: "border-ok text-ok",
  }[tone];
  const shownLabel = label ?? { info: "Note", warn: "Caution", write: "Stopped", ok: "Done" }[tone];
  return (
    <div role={role} className={cn("border-l-4 bg-sheet py-3 pr-4 pl-4", toneCls, className)}>
      <div className="micro mb-0.5">{shownLabel}</div>
      <p className="text-body font-medium text-ink">{title}</p>
      {children && <div className="mt-1 text-compact text-ink-2">{children}</div>}
    </div>
  );
}

export function ErrorNotice({ error, title = "This could not be loaded." }: { readonly error: unknown; readonly title?: string }) {
  const message = error instanceof Error ? error.message : "An unexpected error occurred.";
  const corr = typeof error === "object" && error !== null && "correlationId" in error ? (error as { correlationId?: string }).correlationId : undefined;
  return (
    <Notice tone="write" title={title} role="alert">
      <p>{message}</p>
      {corr && <p className="micro mt-1 text-ink-3">Correlation ID {corr}</p>}
    </Notice>
  );
}
