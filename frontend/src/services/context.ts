import { createContext, useContext } from "react";
import type { AccessRequestStatus, Role } from "../types/domain";
import type { Services } from "./contracts/services";

export interface DemoIdentity {
  readonly choices: ReadonlyArray<{ identifier: string; role: Role }>;
  readonly status: AccessRequestStatus | "none";
  readonly select: (identifier: string) => void;
  readonly refresh: () => void;
  readonly markApproved: (identifier: string) => void;
}

export interface AppContextValue {
  readonly demo?: DemoIdentity;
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
