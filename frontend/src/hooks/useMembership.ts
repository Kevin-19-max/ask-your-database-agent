import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "../services/context";
import { qk } from "./queryKeys";

export function useMembers(enabled = true) {
  const { services, workspaceId } = useApp();
  return useQuery({
    queryKey: qk.members(workspaceId ?? "none"),
    queryFn: () => services.members.listMembers(workspaceId ?? ""),
    enabled: enabled && Boolean(workspaceId),
  });
}

export function useRemoveMember() {
  const { services, workspaceId } = useApp();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (memberId: string) => services.members.removeMember(workspaceId ?? "", memberId),
    onSettled: () => client.invalidateQueries({ queryKey: qk.members(workspaceId ?? "none") }),
  });
}

export function useAccessRequests() {
  const { services, workspaceId } = useApp();
  return useQuery({
    queryKey: qk.requests(workspaceId ?? "none"),
    queryFn: () => services.members.listRequests(workspaceId ?? ""),
    enabled: Boolean(workspaceId),
  });
}

export function useDecideRequest() {
  const { services, workspaceId, demo } = useApp();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (v: { requestId: string; decision: "approve" | "reject" }) =>
      services.members.decideRequest(workspaceId ?? "", v.requestId, v.decision),
    onSuccess: (request) => {
      if (request.status === "approved") demo?.markApproved(request.requester.email);
    },
    onSettled: () => {
      client.invalidateQueries({ queryKey: qk.requests(workspaceId ?? "none") });
      client.invalidateQueries({ queryKey: qk.members(workspaceId ?? "none") });
    },
  });
}

export function useInvitation() {
  const { services, workspaceId } = useApp();
  return useQuery({
    queryKey: qk.invitation(workspaceId ?? "none"),
    queryFn: () => services.invitations.get(workspaceId ?? ""),
    enabled: Boolean(workspaceId),
  });
}

export function useGenerateInvitation() {
  const { services, workspaceId } = useApp();
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => services.invitations.generate(workspaceId ?? ""),
    onSettled: () => client.invalidateQueries({ queryKey: qk.invitation(workspaceId ?? "none") }),
  });
}
