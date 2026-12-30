import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../services/context";
import type { UserPreferences } from "../services/contracts/services";
import { qk } from "./queryKeys";

const DEFAULTS: UserPreferences = { timeFormat: "24h", tableDensity: "comfortable", reduceMotion: false };

export function usePreferences(): UserPreferences {
  const { services } = useApp();
  const q = useQuery({
    queryKey: qk.preferences(),
    queryFn: () => services.settings.getPreferences(),
    staleTime: Infinity,
  });
  return q.data ?? DEFAULTS;
}

export function useSavePreferences() {
  const { services } = useApp();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (p: UserPreferences) => services.settings.savePreferences(p),
    onSuccess: (p) => client.setQueryData(qk.preferences(), p),
  });
}
