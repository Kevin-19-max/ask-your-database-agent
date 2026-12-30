import { useServices } from "../services/context";
import { useNavigate } from "react-router-dom";
import { useConnectionLine, useCurrentWorkspace } from "./useWorkspace";
import { useSubmitQuestion } from "./useQueryRun";

/** Shared composer wiring for Desk and Ask. */
export function useAsk() {
  const { capabilities } = useServices();
  const navigate = useNavigate();
  const ws = useCurrentWorkspace();
  const line = useConnectionLine();
  const submitter = useSubmitQuestion();
  const role = ws.data?.myRole === "owner" ? "owner" : ws.data?.myRole === "regular" ? "regular" : undefined;

  let unavailableReason: string | undefined;
  if (line.data && line.data.status !== "connected") {
    unavailableReason =
      role === "owner" && capabilities.connectionManagement
        ? line.data.status === "not_configured"
          ? "Connect a database before asking questions."
          : "The database connection is unavailable. Retest or update it on the Connection page."
        : "The workspace database is not available right now. Contact the workspace Owner.";
  }

  const submit = (question: string) =>
    submitter.submit(question, (record) => navigate(`/query/${record.id}`));

  return {
    capabilities,
    ws,
    line,
    role,
    unavailableReason,
    submit,
    busy: submitter.isPending,
    error: submitter.error,
    resetError: submitter.reset,
  } as const;
}
