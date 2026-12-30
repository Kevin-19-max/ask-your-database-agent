import { createContext, useContext } from "react";
import type { Role } from "../types/domain";
import type { Services } from "./contracts/services";

export interface AppContextValue {
  readonly services: Services;
  readonly persona: Role;
  readonly setPersona: (p: Role) => void;
  readonly workspaceId: string | null;
  readonly setWorkspaceId: (id: string) => void;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside <AppProvider>");
  return ctx;
}

export function useServices(): Services {
  return useApp().services;
}
