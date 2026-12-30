import type {
  AccessRequest,
  AccessRequestStatus,
  ConnectionDetails,
  ConnectionInput,
  ConnectionLineData,
  GeneratedInvitation,
  HistoryFilter,
  HistoryPage,
  InvitationState,
  Member,
  MyAccessRequest,
  QueryRecord,
  ReadOnlyCredentialInput,
  Role,
  TestConnectionResult,
  UserRef,
  Workspace,
} from "../../types/domain";

/**
 * Service contracts consumed by hooks and components. A single composition
 * point (services/provider) chooses the implementation — mock today, the
 * FastAPI adapter later. UI code never imports mock internals.
 */

export interface SessionInfo {
  readonly user: UserRef;
  /** Demo persona — a local-only construct, not authentication. */
  readonly persona: Role;
}

export interface WorkspaceService {
  listWorkspaces(): Promise<readonly Workspace[]>;
  getWorkspace(workspaceId: string): Promise<Workspace>;
  renameWorkspace(workspaceId: string, name: string): Promise<Workspace>;
}

export interface ConnectionService {
  getDetails(workspaceId: string): Promise<ConnectionDetails>;
  /** Line data is role-scoped by the service: hosts are omitted for members. */
  getConnectionLine(workspaceId: string): Promise<ConnectionLineData>;
  test(workspaceId: string, input: ConnectionInput): Promise<TestConnectionResult>;
  save(workspaceId: string, input: ConnectionInput): Promise<ConnectionDetails>;
  retest(workspaceId: string): Promise<TestConnectionResult>;
  testReadOnly(
    workspaceId: string,
    input: ReadOnlyCredentialInput,
  ): Promise<TestConnectionResult>;
  saveReadOnly(
    workspaceId: string,
    input: ReadOnlyCredentialInput,
  ): Promise<ConnectionDetails>;
  removeReadOnly(workspaceId: string): Promise<ConnectionDetails>;
  setFallbackOptIn(workspaceId: string, enabled: boolean): Promise<ConnectionDetails>;
}

export interface ExampleGroup {
  readonly intent: string;
  readonly questions: readonly string[];
}

export interface QueryService {
  /** Example questions supported by the current implementation. */
  listExamples(workspaceId: string): Promise<readonly ExampleGroup[]>;
  /**
   * Submit a question. Resolves with the accepted record (normally In
   * Progress); further status changes arrive via `subscribe`/`get`. The signal
   * aborts the submission request only — use `cancel` for an accepted run.
   */
  submit(
    workspaceId: string,
    question: string,
    options?: { signal?: AbortSignal },
  ): Promise<QueryRecord>;
  get(workspaceId: string, queryId: string): Promise<QueryRecord>;
  /** Best-effort cancellation; the returned record carries the true status. */
  cancel(workspaceId: string, queryId: string): Promise<QueryRecord>;
  /** Live updates while a run is in progress. Returns an unsubscribe fn. */
  subscribe(
    workspaceId: string,
    queryId: string,
    listener: (record: QueryRecord) => void,
  ): () => void;
}

export interface ConfirmationService {
  /** Confirm a write. Sends only the single-use confirmation ID (SRS FR-097). */
  confirm(
    workspaceId: string,
    confirmationId: string,
    ack: { typedTableName?: string },
  ): Promise<QueryRecord>;
  /** Owner declines the write; nothing executes. */
  decline(workspaceId: string, confirmationId: string): Promise<QueryRecord>;
}

export interface HistoryService {
  list(workspaceId: string, filter: HistoryFilter): Promise<HistoryPage>;
  get(workspaceId: string, queryId: string): Promise<QueryRecord>;
}

export interface MembershipService {
  listMembers(workspaceId: string): Promise<readonly Member[]>;
  removeMember(workspaceId: string, memberId: string): Promise<void>;
  listRequests(workspaceId: string): Promise<readonly AccessRequest[]>;
  decideRequest(
    workspaceId: string,
    requestId: string,
    decision: "approve" | "reject",
  ): Promise<AccessRequest>;
}

export interface InvitationService {
  get(workspaceId: string): Promise<InvitationState>;
  generate(workspaceId: string): Promise<GeneratedInvitation>;
}

export interface JoinService {
  /** Key lookup result; invalid keys yield a generic failure, never details. */
  check(key: string): Promise<{ valid: boolean; status: AccessRequestStatus | "none" }>;
  requestAccess(key: string, message?: string): Promise<MyAccessRequest>;
  myStatus(key: string): Promise<MyAccessRequest>;
}

export interface SettingsService {
  getPreferences(): Promise<UserPreferences>;
  savePreferences(prefs: UserPreferences): Promise<UserPreferences>;
}

export interface UserPreferences {
  readonly timeFormat: "12h" | "24h";
  readonly tableDensity: "comfortable" | "compact";
  readonly reduceMotion: boolean;
}

/**
 * Features the active implementation supports. V1 (API mode) deliberately omits onboarding,
 * invitations, connection management, member removal, workspace rename and writes; screens
 * hide those controls instead of offering actions that would fail.
 */
export interface Capabilities {
  readonly invitations: boolean;
  readonly connectionManagement: boolean;
  readonly memberRemoval: boolean;
  readonly workspaceRename: boolean;
  readonly writes: boolean;
}

export const ALL_CAPABILITIES: Capabilities = {
  invitations: true,
  connectionManagement: true,
  memberRemoval: true,
  workspaceRename: true,
  writes: true,
};

export interface Services {
  readonly mode: "mock" | "api";
  readonly capabilities: Capabilities;
  readonly session: SessionInfo;
  readonly workspaces: WorkspaceService;
  readonly connection: ConnectionService;
  readonly queries: QueryService;
  readonly confirmations: ConfirmationService;
  readonly history: HistoryService;
  readonly members: MembershipService;
  readonly invitations: InvitationService;
  readonly join: JoinService;
  readonly settings: SettingsService;
}
