import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../services/context";
import type { QueryRecord } from "../types/domain";
import { qk } from "./queryKeys";

/** Live query record: fetches once, then follows service-pushed updates. */
export function useQueryRecord(queryId: string | undefined) {
  const { services, workspaceId } = useApp();
  const client = useQueryClient();
  const ws = workspaceId ?? "none";

  const query = useQuery({
    queryKey: qk.query(ws, queryId ?? "none"),
    queryFn: () => services.queries.get(ws, queryId ?? ""),
    enabled: Boolean(workspaceId && queryId),
    staleTime: Infinity,
  });

  useEffect(() => {
    if (!workspaceId || !queryId || services.mode === "api") return;
    const unsubscribe = services.queries.subscribe(workspaceId, queryId, (r) => {
      client.setQueryData(qk.query(workspaceId, queryId), r);
      client.invalidateQueries({ queryKey: qk.history(workspaceId) });
    });
    // Re-sync after subscribing so updates emitted before the subscription
    // (between acceptance and this page mounting) are not lost.
    void client.invalidateQueries({ queryKey: qk.query(workspaceId, queryId) });
    return unsubscribe;
  }, [services, workspaceId, queryId, client]);

  return query;
}

/**
 * Submit a question. Guards against double submission with both the mutation
 * pending state and a synchronous in-flight ref.
 */
export function useSubmitQuestion() {
  const { services, workspaceId } = useApp();
  const client = useQueryClient();
  const inFlight = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const mutation = useMutation({
    mutationFn: async (question: string) => {
      if (!workspaceId) throw new Error("No workspace selected.");
      const ac = new AbortController();
      abortRef.current = ac;
      return services.queries.submit(workspaceId, question, { signal: ac.signal });
    },
    onSuccess: (record: QueryRecord) => {
      client.setQueryData(qk.query(record.workspaceId, record.id), record);
      client.invalidateQueries({ queryKey: qk.history(record.workspaceId) });
    },
    onSettled: () => {
      inFlight.current = false;
      abortRef.current = null;
    },
  });

  const submit = (question: string, onAccepted: (r: QueryRecord) => void) => {
    if (inFlight.current) return;
    inFlight.current = true;
    mutation.mutate(question, { onSuccess: onAccepted });
  };

  const abort = () => abortRef.current?.abort();

  return { submit, abort, isPending: mutation.isPending, error: mutation.error, reset: mutation.reset };
}

export function useCancelRun() {
  const { services, workspaceId } = useApp();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (queryId: string) => services.queries.cancel(workspaceId ?? "", queryId),
    onSuccess: (r) => client.setQueryData(qk.query(r.workspaceId, r.id), r),
  });
}

export function useConfirmWrite() {
  const { services, workspaceId } = useApp();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (v: { confirmationId: string; typedTableName?: string }) =>
      services.confirmations.confirm(workspaceId ?? "", v.confirmationId, { typedTableName: v.typedTableName }),
    onSuccess: (r) => {
      client.setQueryData(qk.query(r.workspaceId, r.id), r);
      client.invalidateQueries({ queryKey: qk.history(r.workspaceId) });
    },
  });
}

export function useDeclineWrite() {
  const { services, workspaceId } = useApp();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (confirmationId: string) => services.confirmations.decline(workspaceId ?? "", confirmationId),
    onSuccess: (r) => client.setQueryData(qk.query(r.workspaceId, r.id), r),
  });
}

export function useExamples() {
  const { services, workspaceId } = useApp();
  return useQuery({
    queryKey: qk.examples(workspaceId ?? "none"),
    queryFn: () => services.queries.listExamples(workspaceId ?? ""),
    enabled: Boolean(workspaceId),
    staleTime: Infinity,
  });
}
