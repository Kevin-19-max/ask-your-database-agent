import { useCallback, useMemo, useState, type ReactNode } from "react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import type { Role } from "../types/domain";
import type { Services } from "./contracts/services";
import { AppContext, type AppContextValue, type DemoIdentity } from "./context";
import { createServices, DEFAULT_WORKSPACE_ID } from "./index";
import { createQueryClient } from "./queryClient";

interface Props {
  readonly children: ReactNode;
  readonly initialPersona?: Role;
  readonly initialWorkspaceId?: string;
  readonly demo?: DemoIdentity;
  readonly queryClient?: QueryClient;
  /** Use the server-resolved identity in API mode or inject services in tests. */
  readonly servicesFactory?: (persona: Role) => Services;
}

export function AppProvider({
  children,
  initialPersona = "owner",
  initialWorkspaceId = DEFAULT_WORKSPACE_ID,
  demo,
  queryClient,
  servicesFactory = createServices,
}: Props) {
  const [client] = useState(() => queryClient ?? createQueryClient());
  const [persona, setPersonaState] = useState<Role>(initialPersona);
  const [workspaceId, setWorkspaceIdState] = useState<string | null>(
    initialPersona === "applicant" ? null : initialWorkspaceId,
  );
  const services = useMemo(() => servicesFactory(persona), [servicesFactory, persona]);

  const setPersona = useCallback((p: Role) => {
    // Clear every cached workspace-scoped result before the new identity
    // renders, so nothing from the previous persona can be shown.
    client.cancelQueries();
    client.clear();
    setPersonaState(p);
    setWorkspaceIdState(p === "applicant" ? null : DEFAULT_WORKSPACE_ID);
  }, [client]);

  const setWorkspaceId = useCallback((id: string) => {
    client.cancelQueries();
    client.removeQueries({ predicate: (q) => q.queryKey[0] === "ws" });
    setWorkspaceIdState(id);
  }, [client]);

  const value = useMemo<AppContextValue>(
    () => ({ demo, services, persona, setPersona, workspaceId, setWorkspaceId }),
    [demo, services, persona, setPersona, workspaceId, setWorkspaceId],
  );

  return (
    <QueryClientProvider client={client}>
      <AppContext.Provider value={value}>{children}</AppContext.Provider>
    </QueryClientProvider>
  );
}
