import { afterEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AppRoutes } from "./AppRoutes";
import { DevIdentityRoot } from "./services/api/DevIdentityRoot";
import { PERSONA_HEADER } from "./services/api/http";

const owner = "owner@test.local";
const applicant = "new@test.local";

function renderDemo(route: string) {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <DevIdentityRoot><AppRoutes /></DevIdentityRoot>
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

it("does not fall back to mocks when development identities are disabled", async () => {
  vi.stubGlobal("fetch", async () => Response.json({}, { status: 404 }));
  renderDemo("/");
  expect(await screen.findByText(/development personas are disabled/i)).toBeInTheDocument();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Your question")).not.toBeInTheDocument();
});

it("isolates applicants, requests access without a key, and reloads membership from /me", async () => {
  const user = userEvent.setup();
  const calls: string[] = [];
  let role = "applicant";
  const workspace = { id: 42, name: "Demo workspace" };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const id = new Headers(init.headers).get(PERSONA_HEADER);
    const path = url.slice("/api/v1".length);
    calls.push(`${id} ${init.method} ${path}`);
    switch (path) {
      case "/dev/personas":
        return Response.json([{ sign_in_identifier: owner, role: "owner" }, { sign_in_identifier: applicant, role: "applicant" }]);
      case "/me":
        return Response.json({ user: { sign_in_identifier: id }, workspace: id === owner || role !== "applicant" ? workspace : null, role: id === owner ? "owner" : role,
          identity_mode: "development_persona", access_request: null });
      case "/workspace":
        return Response.json({ ...workspace, my_role: id === owner ? "owner" : role, examples: [],
          connection: { status: "connected", database: id === owner ? "sample.db" : null } });
      case "/access-requests":
        return Response.json({ status: "pending", requested_at: "2026-01-01T00:00:00Z" }, { status: 201 });
      case "/queries?limit=100":
        return Response.json({ items: id === owner ? [{ id: 1, requester: owner, question: "Owner only question",
          status: "not_generated", submitted_at: "2026-01-01T00:00:00Z" }] : [], next_before: null });
      default:
        return Response.json({}, { status: 404 });
    }
  });
  renderDemo("/");
  expect(await screen.findByText("Owner only question")).toBeInTheDocument();
  await user.click(screen.getByRole("link", { name: /Connection/ }));
  expect(await screen.findByText(/backend configures one read-only database/)).toBeInTheDocument();
  expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
  await user.click(screen.getByRole("link", { name: /Workspace/ }));
  expect(await screen.findByRole("link", { name: "Access requests" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Invitations" })).not.toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText(/Demo persona/), applicant);
  await user.click(await screen.findByRole("button", { name: "Request access" }));
  expect(await screen.findByText("Request pending")).toBeInTheDocument();
  expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  expect(calls.filter((call) => call.startsWith(applicant))).toEqual([
    `${applicant} GET /me`, `${applicant} POST /access-requests`,
  ]);
  role = "regular_user";
  await user.click(screen.getByRole("button", { name: "Refresh status" }));
  expect(await screen.findByText(/No questions yet/)).toBeInTheDocument();
  expect(screen.queryByText("Owner only question")).not.toBeInTheDocument();
  expect(screen.getByText("Your recent questions")).toBeInTheDocument();
});

it.each([
  ["failed", "llm_not_configured", "not_run", "sql", "Not run", /Azure OpenAI is not configured/],
  ["blocked", "target_query_rejected", "rejected", "checked", "Rejected", /blocked by the read-only policy/],
] as const)("shows the stored %s outcome without implying execution", async (status, error_code, validation_status, stopped_at, validation, message) => {
  const workspace = { id: 1, name: "Local" };
  vi.stubGlobal("fetch", async (url: string) => {
    switch (url.slice("/api/v1".length)) {
      case "/dev/personas": return Response.json([{ sign_in_identifier: owner, role: "owner" }]);
      case "/me": return Response.json({ user: { sign_in_identifier: owner }, workspace, role: "owner", identity_mode: "development_persona" });
      case "/workspace": return Response.json({ ...workspace, my_role: "owner", connection: { status: "connected" } });
      case "/queries/7": return Response.json({ id: 7, question: "What is in stock?", requester: owner,
        status, error_code, validation_status, stopped_at, execution_started_at: null, execution_finished_at: null,
        submitted_at: "2026-01-01T00:00:00Z", sql: status === "blocked" ? "SELECT bad FROM products" : null, result: null });
      default: return Response.json({}, { status: 404 });
    }
  });
  renderDemo("/history/7");
  expect(await screen.findByText(message)).toBeInTheDocument();
  expect(screen.getByText(validation)).toBeInTheDocument();
  expect(screen.getByText("Not started")).toBeInTheDocument();
  if (status === "blocked") expect(screen.getByText("Rejected SQL")).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});
