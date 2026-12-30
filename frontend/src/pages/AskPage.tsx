import { useServices } from "../services/context";
import { useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAsk } from "../hooks/useAsk";
import { useExamples } from "../hooks/useQueryRun";
import { errorMessage } from "../services/contracts/errors";
import { QueryComposer, type QueryComposerHandle } from "../components/query/QueryComposer";
import { ExampleList } from "../components/query/ExampleList";
import { ErrorNotice, Loading, Notice } from "../components/ui/Feedback";
import { PageHeader, SectionHeading } from "../components/ui/misc";

function draftFromState(state: unknown, userId: string): string {
  if (state && typeof state === "object" && "userId" in state && state.userId === userId && "draft" in state && typeof state.draft === "string") return state.draft;
  return "";
}

export function AskPage() {
  const userId = useServices().session.user.id;
  const location = useLocation();
  const { ws, line, role, unavailableReason, submit, busy, error } = useAsk();
  const [draft, setDraft] = useState(() => draftFromState(location.state, userId));
  const fromHistory = draftFromState(location.state, userId) !== "";
  const composer = useRef<QueryComposerHandle>(null);
  const examples = useExamples();

  if (ws.isLoading) return <Loading label="Opening workspace" />;
  if (ws.isError) return <ErrorNotice error={ws.error} />;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader index="02 · Ask" title="New question">
        One question at a time. Earlier questions are not used as context.
      </PageHeader>
      {fromHistory && (
        <Notice tone="info" title="Started from a previous question.">
          This is a new, independent question. Nothing from the earlier run is carried over, and nothing runs until you submit.
        </Notice>
      )}
      <QueryComposer
        ref={composer}
        value={draft}
        onChange={setDraft}
        onSubmit={submit}
        busy={busy}
        unavailableReason={unavailableReason}
        databaseLabel={line.data?.databaseLabel}
        role={role}
      />
      {error && <Notice tone="write" role="alert" title="The question was not submitted.">{errorMessage(error)}</Notice>}
      {examples.data && line.data?.status === "connected" && (
        <section aria-labelledby="ask-examples" className="flex flex-col gap-4">
          <SectionHeading id="ask-examples" title="Supported example questions" aside="Select one to fill the box" />
          <ExampleList groups={examples.data} onPick={(q) => { setDraft(q); composer.current?.focus(); }} />
        </section>
      )}
    </div>
  );
}
