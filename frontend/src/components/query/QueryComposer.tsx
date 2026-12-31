import { useServices } from "../../services/context";
import { forwardRef, useId, useImperativeHandle, useLayoutEffect, useRef, type FormEvent } from "react";
import { CornerDownLeft, X } from "lucide-react";
import { LIMITS } from "../../utils/constants";
import { validateQuestion } from "../../utils/question";
import { cn } from "../../utils/cn";
import { Button } from "../ui/Button";

export interface QueryComposerHandle {
  focus: () => void;
}

interface Props {
  readonly value: string;
  readonly onChange: (v: string) => void;
  readonly onSubmit: (question: string) => void;
  readonly busy: boolean;
  /** Reason submission is unavailable (no connection, etc.). */
  readonly unavailableReason?: string;
  readonly databaseLabel?: string;
  readonly role?: "owner" | "regular";
  readonly size?: "display" | "regular";
  readonly label?: string;
}

/** Shared ruled composer for Desk and Ask. */
export const QueryComposer = forwardRef<QueryComposerHandle, Props>(function QueryComposer(
  { value, onChange, onSubmit, busy, unavailableReason, databaseLabel, role, size = "regular", label = "Your question" },
  ref,
) {
  const { writes } = useServices().capabilities;
  const id = useId();
  const taRef = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => taRef.current?.focus() }), []);

  useLayoutEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 360)}px`;
  }, [value]);

  const problem = validateQuestion(value);
  const over = value.length > LIMITS.maxQuestionLength;
  const disabled = busy || Boolean(unavailableReason) || problem !== null;
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (disabled) return;
    onSubmit(value.trim());
  };

  return (
    <form onSubmit={submit} className="flex flex-col" aria-describedby={`${id}-note`}>
      <label htmlFor={`${id}-q`} className="micro mb-2 text-ink-3">
        {label}
      </label>
      <div className={cn("border-y-2 border-ink bg-sheet", unavailableReason && "bg-well/50")}>
        <textarea
          id={`${id}-q`}
          ref={taRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              submit();
            }
          }}
          rows={size === "display" ? 3 : 2}
          placeholder={writes ? "e.g. Show me the top 10 customers by revenue." : "Which five products have the highest sales revenue?"}
          aria-invalid={over || undefined}
          aria-describedby={`${id}-count ${id}-hint${unavailableReason ? ` ${id}-why` : ""}`}
          disabled={Boolean(unavailableReason)}
          className={cn(
            "ruled block w-full resize-none bg-transparent px-1 py-1.5 text-ink placeholder:text-ink-3/80 focus:outline-none disabled:cursor-not-allowed",
            size === "display" ? "font-serif text-[22px] leading-9 sm:text-[26px]" : "font-serif text-[20px] leading-9",
          )}
        />
      </div>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          {busy && !writes && <p role="status" className="text-compact font-medium text-ink">Processing your question...</p>}
          <p id={`${id}-note`} className="text-compact text-ink-2">
            {writes ? "Each question stands alone. Include names, dates and filters."
              : "Azure OpenAI receives your question and table details. History is stored in plain text. Do not enter sensitive data."}
          </p>
          <p id={`${id}-hint`} className="font-mono text-micro tracking-[0.04em] text-ink-3 uppercase">
            {databaseLabel ? <>Asks <span className="text-ink">{databaseLabel}</span> · </> : null}
            {!writes ? "Read-only access" : role === "owner" ? "Reads run directly · changes need your confirmation" : role === "regular" ? "Read-only access · questions that change data are refused" : null}
          </p>
          {unavailableReason && (
            <p id={`${id}-why`} className="text-compact text-warn" role="note">
              {unavailableReason}
            </p>
          )}
          {problem && problem !== "empty" && (
            <p className="text-compact text-write" role="status">
              {problem}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span id={`${id}-count`} className={cn("font-mono text-micro tabular", over ? "font-semibold text-write" : "text-ink-3")} aria-live={over ? "polite" : "off"}>
            {value.length.toLocaleString("en-GB")} / {LIMITS.maxQuestionLength.toLocaleString("en-GB")}
          </span>
          <Button variant="ghost" size="md" onClick={() => { onChange(""); taRef.current?.focus(); }} disabled={value.length === 0 || busy} aria-label="Clear question">
            <X className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">Clear</span>
          </Button>
          <Button type="submit" variant="primary" size="md" disabled={disabled} aria-keyshortcuts={isMac ? "Meta+Enter" : "Control+Enter"}>
            {busy ? "Submitting…" : "Run question"}
            <kbd className="hidden items-center gap-0.5 border border-ink/40 px-1 font-mono text-micro sm:inline-flex">
              {isMac ? "⌘" : "Ctrl"}
              <CornerDownLeft className="size-3" aria-hidden="true" />
            </kbd>
          </Button>
        </div>
      </div>
    </form>
  );
});
