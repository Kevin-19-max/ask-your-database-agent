import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useHistoryItem } from "../hooks/useHistory";
import { useConnectionLine, useCurrentWorkspace } from "../hooks/useWorkspace";
import { useApp } from "../services/context";
import { isServiceError } from "../services/contracts/errors";
import { QuerySheet } from "../components/query/QuerySheet";
import { ErrorNotice, Loading } from "../components/ui/Feedback";
import { Unavailable } from "../components/layout/Gates";

export function HistoryDetailPage() {
  const { queryId } = useParams();
  const { services } = useApp();
  const ws = useCurrentWorkspace();
  const line = useConnectionLine();
  const item = useHistoryItem(queryId);

  if (item.isLoading || ws.isLoading) return <Loading label="Opening record" />;
  if (item.isError) {
    if (isServiceError(item.error) && item.error.code === "not_found") {
      return <Unavailable title="Record not found">This record does not exist, or you do not have access to it.</Unavailable>;
    }
    return <ErrorNotice error={item.error} title="This record could not be retrieved." />;
  }
  if (!item.data || !ws.data || ws.data.myRole === "applicant") return null;

  return (
    <div className="flex flex-col gap-6">
      <Link to="/history" className="inline-flex w-fit items-center gap-1.5 font-mono text-micro tracking-[0.06em] text-ink-2 uppercase hover:text-ink">
        <ArrowLeft className="size-3.5" aria-hidden="true" /> History
      </Link>
      <QuerySheet
        record={item.data}
        mode="history"
        myRole={ws.data.myRole}
        myUserId={services.session.user.id}
        databaseLabel={line.data?.databaseLabel}
      />
    </div>
  );
}
