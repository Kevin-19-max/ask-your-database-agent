import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from "react";
import { cn } from "../../utils/cn";

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  readonly label: string;
  readonly hint?: ReactNode;
  readonly error?: string;
  readonly mono?: boolean;
  /** Element rendered at the right edge inside the input (e.g. show/hide). */
  readonly adornment?: ReactNode;
}

export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, hint, error, mono, adornment, className, id, ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errId = error ? `${inputId}-err` : undefined;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={inputId} className="micro text-ink-2">
        {label}
      </label>
      <div className="relative">
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={[hintId, errId].filter(Boolean).join(" ") || undefined}
          className={cn(
            "h-10 w-full rounded-ctl border bg-sheet px-3 text-body text-ink placeholder:text-ink-3",
            "border-rule-strong hover:border-ink focus:border-ink focus:outline-2 focus:outline-offset-0 focus:outline-ink",
            mono && "font-mono text-compact",
            error && "border-write",
            adornment ? "pr-12" : undefined,
          )}
          {...rest}
        />
        {adornment && <div className="absolute inset-y-0 right-0 flex items-center pr-1">{adornment}</div>}
      </div>
      {hint && (
        <p id={hintId} className="text-compact text-ink-3">
          {hint}
        </p>
      )}
      {error && (
        <p id={errId} className="flex items-start gap-1.5 text-compact text-write">
          <span aria-hidden="true" className="micro mt-0.5">✕</span>
          <span>{error}</span>
        </p>
      )}
    </div>
  );
});
