import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useApp } from "../services/context";
import type { HistoryFilter } from "../types/domain";
import { qk } from "./queryKeys";

export function useHistory(filter: HistoryFilter, enabled = true) {
  const { services, workspaceId } = useApp();
  return useInfiniteQuery({
    queryKey: qk.history(workspaceId ?? "none", filter),
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => services.history.list(workspaceId ?? "", { ...filter, before: pageParam }),
    getNextPageParam: (page) => page.nextBefore,
    select: ({ pages }) => ({
      items: pages.flatMap((page) => page.items),
      total: pages.reduce((sum, page) => sum + page.total, 0),
    }),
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
