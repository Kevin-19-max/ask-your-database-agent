import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { QueryClient } from "@tanstack/react-query";
import { AppProvider } from "../services/AppProvider";
import { AppRoutes } from "../AppRoutes";
import { createQueryClient } from "../services/queryClient";
import { createMockDb, type MockDb } from "../services/mock/mockDb";
import { createMockServices } from "../services/mock/mockServices";
import type { Services } from "../services/contracts/services";
import type { Role } from "../types/domain";

/**
 * Test harness: renders the real routes against a fresh, immediate mock
 * backend. `wrap` lets a test spy on service calls per persona.
 */
export function renderApp(opts: {
  persona?: Role;
  route?: string;
  db?: MockDb;
  wrap?: (s: Services) => Services;
  queryClient?: QueryClient;
} = {}) {
  const db = opts.db ?? createMockDb();
  const queryClient = opts.queryClient ?? createQueryClient();
  const built = new Map<Role, Services>();
  const factory = (persona: Role) => {
    const existing = built.get(persona);
    if (existing) return existing;
    const base = createMockServices({ persona, latencyScale: 0, db });
    const s = opts.wrap ? opts.wrap(base) : base;
    built.set(persona, s);
    return s;
  };
  const utils = render(
    <MemoryRouter initialEntries={[opts.route ?? "/"]}>
      <AppProvider initialPersona={opts.persona ?? "owner"} servicesFactory={factory} queryClient={queryClient}>
        <AppRoutes />
      </AppProvider>
    </MemoryRouter>,
  );
  return { ...utils, db, queryClient, services: (p: Role) => factory(p) };
}
