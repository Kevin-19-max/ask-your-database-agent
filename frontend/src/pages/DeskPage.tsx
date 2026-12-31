import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAsk } from "../hooks/useAsk";
import { useExamples } from "../hooks/useQueryRun";
import { useHistory } from "../hooks/useHistory";
import { errorMessage } from "../services/contracts/errors";
import { QueryComposer, type QueryComposerHandle } from "../components/query/QueryComposer";
import { ExampleList } from "../components/query/ExampleList";
import { RecentLedger } from "../components/history/RecentLedger";
import { ErrorNotice, Loading, Notice } from "../components/ui/Feedback";
import { SectionHeading } from "../components/ui/misc";
import { ButtonLink } from "../components/ui/Button";

const AI_PROCESS = [
  ["01", "Asked", "Your question is saved to history."],
  ["02", "Schema", "MCP finds relevant tables and relationships."],
  ["03", "SQL", "Azure OpenAI proposes a single SELECT."],
  ["04", "Checked", "The backend checks SQL and access before execution."],
  ["05", "Ran", "The database runs the query with time and row limits."],
  ["06", "Result", "The table is saved with your question."],
] as const;

const PROCESS = [
  ["01", "Asked", "Your question is recorded as a standalone request."],
  ["02", "Schema", "Relevant tables and columns are discovered."],
  ["03", "SQL", "One SQL statement is generated."],
  ["04", "Checked", "The statement is validated against your role."],
  ["05", "Confirm", "Changes to data wait for the Owner's explicit confirmation."],
  ["06", "Ran", "The statement runs with time and row limits."],
  ["07", "Result", "Rows are returned as a table — no generated commentary."],
] as const;

function SetupSheet() {
  const steps = [
    ["01", "Connect", "Enter the PostgreSQL host, database and credentials."],
    ["02", "Test", "Run a connection test. Saving is enabled only after it passes."],
    ["03", "Ask", "Ask your first question in plain English."],
  ];
  return (
    <section aria-labelledby="setup-title" className="border border-ink bg-sheet">
      <div className="border-b border-rule px-5 py-4">
        <div className="micro text-ink-3">First use · workspace pending connection</div>
        <h2 id="setup-title" className="mt-1 font-serif text-panel text-ink">Connect a database to begin.</h2>
      </div>
      <ol className="grid sm:grid-cols-3">
        {steps.map(([n, t, d], i) => (
          <li key={n} className={i > 0 ? "border-t border-rule px-5 py-4 sm:border-t-0 sm:border-l" : "px-5 py-4"}>
            <div className="flex items-center gap-2">
              <span aria-hidden="true" className={i === 0 ? "size-3 bg-signal ring-1 ring-ink" : "size-3 border border-rule-strong"} />
              <span className="font-mono text-micro text-ink-3">{n}</span>
              <span className="text-body font-medium text-ink">{t}</span>
            </div>
            <p className="mt-1 text-compact text-ink-2">{d}</p>
          </li>
        ))}
      </ol>
      <div className="border-t border-rule px-5 py-3">
        <ButtonLink to="/connection" variant="primary">Set up the connection</ButtonLink>
      </div>
    </section>
  );
}

export function DeskPage() {
  const { capabilities, ws, line, role, unavailableReason, submit, busy, error } = useAsk();
  const [draft, setDraft] = useState("");
  const composer = useRef<QueryComposerHandle>(null);
  const examples = useExamples();
  const recent = useHistory({}, Boolean(ws.data));

  if (ws.isLoading) return <Loading label="Opening workspace" />;
  if (ws.isError) return <ErrorNotice error={ws.error} />;

  const notConfigured = line.data?.status === "not_configured";
  const items = recent.data?.items.slice(0, 6) ?? [];

  return (
    <div className="flex flex-col gap-10">
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
        <div className="flex flex-col gap-8 lg:col-span-8">
          <header>
            <div className="micro text-ink-3">Desk · {ws.data?.name}</div>
            <h1 className="mt-3 font-serif text-[36px] leading-[42px] text-ink sm:text-display">
              What do you need from your data?
            </h1>
          </header>

          {capabilities.connectionManagement && role === "owner" && notConfigured && <SetupSheet />}

          <QueryComposer
            ref={composer}
            size="display"
            value={draft}
            onChange={setDraft}
            onSubmit={submit}
            busy={busy}
            unavailableReason={unavailableReason}
            databaseLabel={line.data?.databaseLabel}
            role={role}
          />
          {error && <Notice tone="write" role="alert" title="The question was not submitted.">{errorMessage(error)}</Notice>}

          {!notConfigured && (
            <section aria-labelledby="examples-title" className="flex flex-col gap-4">
              <SectionHeading id="examples-title" index="A" title="Example questions" aside="Selecting one fills the box" />
              {examples.isLoading && <Loading label="Loading examples" />}
              {examples.data && (
                <ExampleList
                  groups={examples.data}
                  onPick={(q) => {
                    setDraft(q);
                    composer.current?.focus();
                  }}
                />
              )}
            </section>
          )}
        </div>

        <aside className="flex flex-col gap-8 lg:col-span-4 lg:border-l lg:border-rule lg:pl-8">
          <section aria-labelledby="recent-title">
            <SectionHeading
              id="recent-title"
              index="B"
              title={role === "owner" ? "Workspace ledger" : "Your recent questions"}
              aside={items.length > 0 ? <Link to="/history" className="underline underline-offset-2 hover:text-ink">All history</Link> : undefined}
            />
            {recent.isLoading && <Loading label="Loading history" />}
            {recent.isError && <ErrorNotice error={recent.error} title="History could not be loaded." />}
            {recent.data && items.length === 0 && (
              <p className="py-4 text-compact text-ink-2">
                No questions yet. Your first question will appear here with its status and duration.
              </p>
            )}
            {items.length > 0 && <RecentLedger items={items} />}
          </section>

          <section aria-labelledby="process-title">
            <SectionHeading id="process-title" index="C" title="How a question runs" />
            <ol className="mt-1">
              {(capabilities.writes ? PROCESS : AI_PROCESS).map(([n, t, d]) => (
                <li key={n} className="grid grid-cols-[28px_1fr] gap-x-2 border-b border-rule py-2 last:border-b-0">
                  <span className="font-mono text-micro text-ink-3">{n}</span>
                  <span className="text-compact text-ink">
                    <span className="font-medium">{t}.</span> <span className="text-ink-2">{d}</span>
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}
