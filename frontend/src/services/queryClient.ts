import { QueryClient } from "@tanstack/react-query";

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false, staleTime: 15_000 },
      // Mutations never retry automatically — a write must never be re-sent.
      mutations: { retry: false, gcTime: 0 },
    },
  });
}
