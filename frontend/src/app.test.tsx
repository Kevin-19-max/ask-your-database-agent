import type { InfiniteData } from "@tanstack/react-query";
import type { HistoryPage } from "./types/domain";
import { describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./test/renderApp";
import { createMockDb } from "./services/mock/mockDb";
import { createMockServices } from "./services/mock/mockServices";
import type { Services } from "./services/contracts/services";

const WS = "ws_northwind";

async function ask(question: string) {
  const user = userEvent.setup();
  const box = await screen.findByLabelText("Your question");
  await user.clear(box);
  await user.type(box, question);
  await user.click(screen.getByRole("button", { name: /run question/i }));
  return user;
}

describe("role-based navigation and visibility", () => {
  it("shows Owner workspace sections to the Owner", async () => {
    renderApp({ persona: "owner", route: "/workspace" });
    const nav = await screen.findByRole("navigation", { name: "Workspace sections" });
    expect(within(nav).getByRole("link", { name: "Members" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Invitations" })).toBeInTheDocument();
  });

  it("shows an unavailable state on an Owner route for a Regular User without fetching", async () => {
    let listMembers: ReturnType<typeof vi.fn> | undefined;
    const wrap = (s: Services) => {
      if (s.session.persona === "regular") listMembers = vi.spyOn(s.members, "listMembers") as unknown as ReturnType<typeof vi.fn>;
      return s;
    };
    renderApp({ persona: "regular", route: "/workspace/members", wrap });
    expect(await screen.findByRole("heading", { name: "Owner access required" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Workspace sections" })).not.toBeInTheDocument();
    expect(listMembers).not.toHaveBeenCalled();
  });

  it("marks the active navigation item with aria-current", async () => {
    renderApp({ persona: "owner", route: "/history" });
    const nav = (await screen.findAllByRole("navigation", { name: "Primary" }))[0];
    expect(within(nav).getByRole("link", { name: /History/ })).toHaveAttribute("aria-current", "page");
  });
});

describe("applicant isolation", () => {
  it("gives applicants a minimal shell with no workspace navigation or data", async () => {
    renderApp({ persona: "applicant", route: "/history" });
    expect(await screen.findByRole("heading", { name: /not a member of a workspace/i })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Primary" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Database connection" })).not.toBeInTheDocument();
  });

  it("lets an applicant request access and see the pending state", async () => {
    const user = userEvent.setup();
    renderApp({ persona: "applicant", route: "/join/NWD-7K4P-9Q2X-DEMO" });
    await user.click(await screen.findByRole("button", { name: "Request access" }));
    expect(await screen.findByRole("heading", { name: "Awaiting owner approval" })).toBeInTheDocument();
  });

  it("shows a generic message for an invalid invitation key", async () => {
    renderApp({ persona: "applicant", route: "/join/NOT-A-KEY" });
    expect(await screen.findByRole("heading", { name: "This invitation is not valid." })).toBeInTheDocument();
  });
});

describe("history isolation", () => {
  it("shows a Regular User only their own history and no requester column", async () => {
    renderApp({ persona: "regular", route: "/history" });
    expect(await screen.findByRole("heading", { name: "Your history" })).toBeInTheDocument();
    const table = await screen.findByRole("table");
    expect(within(table).queryByRole("columnheader", { name: "Requester" })).not.toBeInTheDocument();
    expect(within(table).queryByText("Show me the top 10 customers by revenue.")).not.toBeInTheDocument();
    expect(within(table).getByText("Which products have low inventory?")).toBeInTheDocument();
  });

  it("does not open another user's record by URL", async () => {
    renderApp({ persona: "regular", route: "/history/q_1041" });
    expect(await screen.findByRole("heading", { name: "Record not found" })).toBeInTheDocument();
  });
});

describe("query lifecycle", () => {
  it("returns Not Generated for an unrecognised question", async () => {
    renderApp({ persona: "owner", route: "/query" });
    await ask("Tell me a joke about penguins");
    expect(await screen.findByRole("heading", { name: "No SQL was generated" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /result rows/i })).not.toBeInTheDocument();
  });

  it("denies a Regular User write with nothing executed", async () => {
    renderApp({ persona: "regular", route: "/query" });
    await ask("Delete the customer with ID RATTC who has closed their account.");
    expect(await screen.findByRole("heading", { name: /Denied — your access is read-only/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /review and confirm/i })).not.toBeInTheDocument();
  });

  it("protects against double submission", async () => {
    let submit: ReturnType<typeof vi.fn> | undefined;
    const wrap = (s: Services) => {
      submit = vi.spyOn(s.queries, "submit") as unknown as ReturnType<typeof vi.fn>;
      return s;
    };
    renderApp({ persona: "owner", route: "/query", wrap });
    const user = userEvent.setup();
    const box = await screen.findByLabelText("Your question");
    await user.type(box, "Which products have low inventory?");
    const button = screen.getByRole("button", { name: /run question/i });
    await user.dblClick(button);
    await user.keyboard("{Control>}{Enter}{/Control}");
    await screen.findByRole("heading", { name: /low inventory/i });
    expect(submit).toHaveBeenCalledTimes(1);
  });
});

describe("write confirmation", () => {
  it("does not execute a write until the Owner confirms through the dialog", async () => {
    let confirm: ReturnType<typeof vi.fn> | undefined;
    const wrap = (s: Services) => {
      confirm = vi.spyOn(s.confirmations, "confirm") as unknown as ReturnType<typeof vi.fn>;
      return s;
    };
    renderApp({ persona: "owner", route: "/query", wrap });
    const user = await ask("Delete the customer with ID RATTC who has closed their account.");
    expect(await screen.findByRole("heading", { name: "Nothing has executed yet." })).toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /review and confirm/i }));
    const dialog = await screen.findByRole("dialog");
    const execute = within(dialog).getByRole("button", { name: "Execute DELETE" });
    expect(execute).toBeDisabled();
    await user.click(within(dialog).getByRole("checkbox"));
    expect(execute).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Type "DELETE"/), "DELETE");
    expect(execute).toBeEnabled();
    await user.click(execute);

    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    const [, confirmationId, ack] = confirm?.mock.calls[0] ?? [];
    expect(String(confirmationId)).toMatch(/^cf_/);
    expect(JSON.stringify(ack)).not.toMatch(/DELETE FROM/i);
    expect(await screen.findByText(/^Succeeded$/i, { selector: "span" })).toBeInTheDocument();
  });

  it("requires the extra bulk step and the typed table name", async () => {
    renderApp({ persona: "owner", route: "/query" });
    const user = await ask("Delete every row in the audit staging table.");
    await user.click(await screen.findByRole("button", { name: /review and confirm/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Blocked by default: affects all rows/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Continue to override" }));
    await user.click(within(dialog).getByRole("checkbox"));
    await user.type(within(dialog).getByLabelText(/Type "DELETE"/), "DELETE");
    const execute = within(dialog).getByRole("button", { name: "Execute DELETE" });
    expect(execute).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Type the table name/), "audit_staging");
    expect(execute).toBeEnabled();
  });

  it("shows Outcome Unknown without any retry action", async () => {
    const db = createMockDb();
    const owner = createMockServices({ persona: "owner", latencyScale: 0, db });
    const accepted = await owner.queries.submit(WS, "Archive last quarter's telemetry into the warehouse table.");
    const awaiting = await vi.waitFor(async () => {
      const r = await owner.queries.get(WS, accepted.id);
      if (r.status !== "awaiting_confirmation") throw new Error("not yet");
      return r;
    });
    await owner.confirmations.confirm(WS, awaiting.preview?.confirmationId ?? "", {});

    renderApp({ persona: "owner", route: `/query/${accepted.id}`, db });
    expect(await screen.findByText("Outcome unknown", { selector: "#ou-title" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /retry|run again|edit as new/i })).not.toBeInTheDocument();
  });
});

describe("credential handling", () => {
  it("keeps passwords out of browser storage and query caches", async () => {
    const secret = "S3cret-PW-never-stored";
    const user = userEvent.setup();
    const { queryClient } = renderApp({ persona: "owner", route: "/connection" });
    await user.click(await screen.findByRole("button", { name: "Replace password" }));
    await user.type(screen.getByLabelText("New password"), secret);
    await user.click(screen.getByRole("button", { name: "Test connection" }));
    const save = screen.getByRole("button", { name: "Save connection" });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    expect(await screen.findByText("Connection saved.")).toBeInTheDocument();

    const storage = JSON.stringify({ ...window.localStorage }) + JSON.stringify({ ...window.sessionStorage }) + document.cookie;
    expect(storage).not.toContain(secret);
    const caches = JSON.stringify(queryClient.getQueryCache().getAll().map((q) => q.state)) +
      JSON.stringify(queryClient.getMutationCache().getAll().map((m) => m.state));
    expect(caches).not.toContain(secret);
    expect(window.location.href).not.toContain(secret);
    expect((screen.queryByLabelText("New password") as HTMLInputElement | null)?.value ?? "").toBe("");
  });

  it("invalidates a passed test when the values change", async () => {
    const user = userEvent.setup();
    renderApp({ persona: "owner", route: "/connection" });
    await user.click(await screen.findByRole("button", { name: "Replace password" }));
    await user.type(screen.getByLabelText("New password"), "pw-one");
    await user.click(screen.getByRole("button", { name: "Test connection" }));
    const save = screen.getByRole("button", { name: "Save connection" });
    await waitFor(() => expect(save).toBeEnabled());
    await user.type(screen.getByLabelText("Port"), "1");
    expect(save).toBeDisabled();
  });
});

describe("persona switching", () => {
  it("clears workspace-scoped cached data when the demo persona changes", async () => {
    const user = userEvent.setup();
    const { queryClient } = renderApp({ persona: "owner", route: "/history" });
    expect(await screen.findByRole("heading", { name: "Workspace history" })).toBeInTheDocument();
    expect(queryClient.getQueryCache().findAll({ queryKey: ["ws", WS, "history"] }).length).toBeGreaterThan(0);

    const clear = vi.spyOn(queryClient, "clear");
    const group = screen.getAllByRole("radiogroup")[0];
    await user.click(within(group).getByRole("radio", { name: "Regular" }));
    expect(clear).toHaveBeenCalled();

    await user.click((await screen.findAllByRole("link", { name: /History/ }))[0]);
    expect(await screen.findByRole("heading", { name: "Your history" })).toBeInTheDocument();
    await waitFor(() => {
      const histories = queryClient.getQueryCache().findAll({ queryKey: ["ws", WS, "history"] });
      expect(histories.length).toBeGreaterThan(0);
      for (const q of histories) {
        const data = q.state.data as InfiniteData<HistoryPage> | undefined;
        expect(data?.pages.flatMap((page) => page.items).every((r) => r.requester.id === "u_regular")).toBe(true);
      }
    });
  });
});
