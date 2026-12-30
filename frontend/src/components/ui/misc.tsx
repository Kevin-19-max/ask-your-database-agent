import { useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "../../utils/cn";

/** Visually hidden polite live region for important state changes. */
export function LiveAnnouncer({ message, assertive = false }: { readonly message: string; readonly assertive?: boolean }) {
  return (
    <div aria-live={assertive ? "assertive" : "polite"} aria-atomic="true" className="sr-only">
      {message}
    </div>
  );
}

export function PageHeader({
  index,
  title,
  children,
  actions,
}: {
  readonly index: string;
  readonly title: string;
  readonly children?: ReactNode;
  readonly actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 border-b border-ink pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <div className="micro mb-2 text-ink-3">{index}</div>
        <h1 className="font-serif text-headline text-ink">{title}</h1>
        {children && <div className="mt-2 max-w-2xl text-body text-ink-2">{children}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function SectionHeading({ index, title, aside, id }: { readonly index?: string; readonly title: string; readonly aside?: ReactNode; readonly id?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-rule pb-2">
      <h2 id={id} className="flex items-baseline gap-3 text-section font-medium text-ink">
        {index && <span className="micro text-ink-3">{index}</span>}
        {title}
      </h2>
      {aside && <div className="text-compact text-ink-3">{aside}</div>}
    </div>
  );
}

export function CopyButton({
  value,
  label,
  className,
  tone = "light",
}: {
  readonly value: string;
  readonly label: string;
  readonly className?: string;
  readonly tone?: "light" | "dark";
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
    window.setTimeout(() => setState("idle"), 1800);
  };
  return (
    <button
      type="button"
      onClick={onCopy}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-ctl px-2.5 font-mono text-micro tracking-[0.06em] uppercase",
        tone === "dark" ? "text-code-muted hover:bg-code-2 hover:text-code-text" : "text-ink-2 hover:bg-well hover:text-ink",
        className,
      )}
    >
      {state === "copied" ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
      <span>{state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : label}</span>
      <span className="sr-only" aria-live="polite">
        {state === "copied" ? `${label}: copied to clipboard` : ""}
      </span>
    </button>
  );
}

export function MetaItem({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="micro text-ink-3">{label}</dt>
      <dd className="truncate font-mono text-compact text-ink">{children}</dd>
    </div>
  );
}
