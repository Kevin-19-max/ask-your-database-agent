import { useParams } from "react-router-dom";
import { useQueryRecord } from "../hooks/useQueryRun";
import { useConnectionLine, useCurrentWorkspace } from "../hooks/useWorkspace";
import { useApp } from "../services/context";
import { QuerySheet } from "../components/query/QuerySheet";
import { ErrorNotice, Loading } from "../components/ui/Feedback";
import { Unavailable } from "../components/layout/Gates";
import { isServiceError } from "../services/contracts/errors";

export function QueryPage() {
  const { queryId } = useParams();
  const { services } = useApp();
  const ws = useCurrentWorkspace();
  const line = useConnectionLine();
  const q = useQueryRecord(queryId);

  if (q.isLoading || ws.isLoading) return <Loading label="Opening query sheet" />;
  if (q.isError) {
    if (isServiceError(q.error) && q.error.code === "not_found") {
      return <Unavailable title="Query not found">This query does not exist, or you do not have access to it.</Unavailable>;
    }
    return <ErrorNotice error={q.error} />;
  }
  if (!q.data || !ws.data || ws.data.myRole === "applicant") return null;

  return (
    <QuerySheet
      record={q.data}
      mode="live"
      myRole={ws.data.myRole}
      myUserId={services.session.user.id}
      databaseLabel={line.data?.databaseLabel}
    />
  );
}
