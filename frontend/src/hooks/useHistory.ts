import { useQuery } from "@tanstack/react-query";
import { useApp } from "../services/context";
import type { HistoryFilter } from "../types/domain";
import { qk } from "./queryKeys";

export function useHistory(filter: HistoryFilter, enabled = true) {
  const { services, workspaceId } = useApp();
  return useQuery({
    queryKey: qk.history(workspaceId ?? "none", filter),
    queryFn: () => services.history.list(workspaceId ?? "", filter),
    enabled: enabled && Boolean(workspaceId),
    staleTime: 0,
  });
}

export function useHistoryItem(queryId: string | undefined) {
  const { services, workspaceId } = useApp();
  return useQuery({
    queryKey: qk.historyItem(workspaceId ?? "none", queryId ?? "none"),
    queryFn: () => services.history.get(workspaceId ?? "", queryId ?? ""),
    enabled: Boolean(workspaceId && queryId),
  });
}
