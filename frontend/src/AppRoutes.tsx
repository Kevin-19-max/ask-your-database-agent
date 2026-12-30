import { Link, Route, Routes } from "react-router-dom";
import { useApp } from "./services/context";
import { AppShell, ApplicantShell } from "./components/layout/AppShell";
import { OwnerOnly } from "./components/layout/Gates";
import { DeskPage } from "./pages/DeskPage";
import { AskPage } from "./pages/AskPage";
import { QueryPage } from "./pages/QueryPage";
import { HistoryPage } from "./pages/HistoryPage";
import { HistoryDetailPage } from "./pages/HistoryDetailPage";
import { ConnectionPage } from "./pages/ConnectionPage";
import { WorkspaceLayout } from "./pages/workspace/WorkspaceLayout";
import { WorkspaceDetailsPage } from "./pages/workspace/WorkspaceDetailsPage";
import { MembersPage } from "./pages/workspace/MembersPage";
import { RequestsPage } from "./pages/workspace/RequestsPage";
import { InvitationsPage } from "./pages/workspace/InvitationsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { AccessPage } from "./pages/AccessPage";
import { JoinPage } from "./pages/JoinPage";
import { NotFoundPage } from "./pages/NotFoundPage";

function NoWorkspaceAccess() {
  return (
    <div className="flex flex-col gap-6">
      <header className="border-b border-ink pb-5">
        <div className="micro mb-2 text-ink-3">No workspace access</div>
        <h1 className="font-serif text-headline text-ink">You are not a member of a workspace yet.</h1>
      </header>
      <p className="text-body text-ink-2">
        Workspace data, history and connections are available only after the workspace Owner approves your access request.
        Open the invitation link you were given to request access.
      </p>
      <p className="text-body">
        <Link to="/join/NWD-7K4P-9Q2X-DEMO" className="underline underline-offset-4 hover:text-signal-deep">Open the demo invitation</Link>
      </p>
    </div>
  );
}

export function AppRoutes() {
  const { workspaceId, services } = useApp();
  const { invitations } = services.capabilities;
  return (
    <Routes>
      <Route element={<ApplicantShell />}>
        {invitations && <Route path="/join/:key" element={<JoinPage />} />}
        {!workspaceId && <Route path="*" element={invitations ? <NoWorkspaceAccess /> : <AccessPage />} />}
      </Route>
      {workspaceId && (
        <Route element={<AppShell />}>
          <Route index element={<DeskPage />} />
          <Route path="query" element={<AskPage />} />
          <Route path="query/:queryId" element={<QueryPage />} />
          <Route path="history" element={<HistoryPage />} />
          <Route path="history/:queryId" element={<HistoryDetailPage />} />
          <Route path="connection" element={<ConnectionPage />} />
          <Route path="workspace" element={<WorkspaceLayout />}>
            <Route index element={<WorkspaceDetailsPage />} />
            <Route path="members" element={<OwnerOnly><MembersPage /></OwnerOnly>} />
            <Route path="requests" element={<OwnerOnly><RequestsPage /></OwnerOnly>} />
            {invitations && <Route path="invitations" element={<OwnerOnly><InvitationsPage /></OwnerOnly>} />}
          </Route>
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      )}
    </Routes>
  );
}
