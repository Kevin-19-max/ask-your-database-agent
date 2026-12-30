import type { Role } from "../types/domain";
import type { Services } from "./contracts/services";
import { createMockServices } from "./mock/mockServices";

/**
 * The single composition point that selects the service implementation.
 * Only the mock implementation exists today. A FastAPI adapter will be added
 * under services/api once the backend publishes its OpenAPI contract.
 */
export function createServices(persona: Role): Services {
  const mode = import.meta.env.VITE_AYDA_SERVICE_MODE ?? "mock";
  if (mode !== "mock") {
    throw new Error("Only the simulated service mode is available in this build.");
  }
  return createMockServices({ persona });
}

export const DEFAULT_WORKSPACE_ID = "ws_northwind";
