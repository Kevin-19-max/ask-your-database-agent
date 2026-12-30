import type { QueryRecord } from "../../types/domain";
import { usePreferences } from "../../hooks/usePreferences";
import { formatTimestamp, queryRef } from "../../utils/format";
import { cn } from "../../utils/cn";

/** The submitted question as an editorial headline with a mono reference line. */
export function QueryHeadline({ record, databaseLabel }: { readonly record: QueryRecord; readonly databaseLabel?: string }) {
  const prefs = usePreferences();
  const isWrite = record.operation !== undefined && record.operation !== "SELECT";
  return (
    <header className={cn("border-t-4 pt-3", isWrite ? "border-write" : "border-ink")}>
      <p className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-micro tracking-[0.06em] text-ink-3 uppercase">
        <span className="text-ink">{queryRef(record.id)}</span>
        <span aria-hidden="true">·</span>
        <time dateTime={record.submittedAt}>{formatTimestamp(record.submittedAt, prefs.timeFormat === "12h")}</time>
        <span aria-hidden="true">·</span>
        <span>{record.requester.name}</span>
        {databaseLabel && (
          <>
            <span aria-hidden="true">·</span>
            <span>DB {databaseLabel}</span>
          </>
        )}
        {isWrite && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-write">Changes data</span>
          </>
        )}
      </p>
      <h1 className="mt-3 max-w-4xl font-serif text-[28px] leading-9 text-ink sm:text-headline">
        <span aria-hidden="true" className="mr-1 text-ink-3">“</span>
        {record.question}
        <span aria-hidden="true" className="ml-0.5 text-ink-3">”</span>
      </h1>
    </header>
  );
}
