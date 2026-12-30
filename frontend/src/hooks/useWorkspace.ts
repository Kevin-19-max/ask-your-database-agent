import { useQuery } from "@tanstack/react-query";
import { useApp } from "../services/context";
import { qk } from "./queryKeys";

export function useWorkspaces() {
  const { services, persona } = useApp();
  return useQuery({
    queryKey: qk.workspaces(),
    queryFn: () => services.workspaces.listWorkspaces(),
    enabled: persona !== "applicant",
  });
}

/** Current workspace with the caller's role, as reported by the service. */
export function useCurrentWorkspace() {
  const { services, workspaceId } = useApp();
  return useQuery({
    queryKey: qk.workspace(workspaceId ?? "none"),
    queryFn: () => services.workspaces.getWorkspace(workspaceId ?? ""),
    enabled: Boolean(workspaceId),
  });
}

export function useConnectionLine() {
  const { services, workspaceId } = useApp();
  return useQuery({
    queryKey: qk.connectionLine(workspaceId ?? "none"),
    queryFn: () => services.connection.getConnectionLine(workspaceId ?? ""),
    enabled: Boolean(workspaceId),
  });
}
