import type { HistoryFilter } from "../types/domain";

/** Every workspace-scoped key starts with ["ws", workspaceId]. */
export const qk = {
  workspaces: () => ["workspaces"] as const,
  preferences: () => ["preferences"] as const,
  workspace: (ws: string) => ["ws", ws, "workspace"] as const,
  connectionLine: (ws: string) => ["ws", ws, "connection-line"] as const,
  connection: (ws: string) => ["ws", ws, "connection"] as const,
  examples: (ws: string) => ["ws", ws, "examples"] as const,
  query: (ws: string, id: string) => ["ws", ws, "query", id] as const,
  history: (ws: string, f?: HistoryFilter) =>
    f ? (["ws", ws, "history", f] as const) : (["ws", ws, "history"] as const),
  historyItem: (ws: string, id: string) => ["ws", ws, "history-item", id] as const,
  members: (ws: string) => ["ws", ws, "members"] as const,
  requests: (ws: string) => ["ws", ws, "requests"] as const,
  invitation: (ws: string) => ["ws", ws, "invitation"] as const,
  join: (key: string) => ["join", key] as const,
};
