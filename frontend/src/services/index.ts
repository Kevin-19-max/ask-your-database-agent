import type { Role } from "../types/domain";
import type { Services } from "./contracts/services";
import { createMockServices } from "./mock/mockServices";

// Only used by the standalone simulated preview and the mock test harness.
export function createServices(persona: Role): Services {
  return createMockServices({ persona });
}

export const DEFAULT_WORKSPACE_ID = "ws_northwind";
