import { cn } from "../../utils/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "ink";
export type ButtonSize = "sm" | "md" | "lg";

const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-signal text-ink border border-ink hover:bg-[#bde22f] disabled:bg-well disabled:text-ink-3 disabled:border-rule",
  ink: "bg-ink text-sheet border border-ink hover:bg-ink-2 disabled:bg-well disabled:text-ink-3 disabled:border-rule",
  secondary:
    "bg-sheet text-ink border border-rule-strong hover:border-ink hover:bg-white disabled:text-ink-3 disabled:border-rule",
  ghost: "bg-transparent text-ink-2 border border-transparent hover:text-ink hover:bg-well disabled:text-ink-3",
  danger:
    "bg-write text-white border border-write hover:bg-[#8f2914] disabled:bg-well disabled:text-ink-3 disabled:border-rule",
};

const sizes: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-compact gap-1.5",
  md: "h-10 px-4 text-compact gap-2",
  lg: "h-12 px-5 text-body gap-2",
};

export function buttonClass(variant: ButtonVariant = "secondary", size: ButtonSize = "md", className?: string): string {
  return cn(
    "inline-flex shrink-0 items-center justify-center rounded-ctl font-medium whitespace-nowrap transition-colors",
    variants[variant],
    sizes[size],
    className,
  );
}
