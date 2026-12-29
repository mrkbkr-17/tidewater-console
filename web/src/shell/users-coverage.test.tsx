import { screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { isTeam } from "@/lib/queries";

// Console users and roles in the browser: the console team (admin), a viewer,
// a person with no role and a renamed team role. The console keeps no accounts: roles come from directory groups at
// sign-in. Made-up people; the server is a stand-in.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const VIEWER = { ...ADMIN_ME, person: { id: "jo", name: "Jo Viewer" }, roles: ["reader"] };
const NOBODY = { ...ADMIN_ME, person: { id: "kai", name: "Kai Nobody" }, roles: [] as string[] };
const EMPTY = {
  "/api/v1/plugins": { plugins: [], registered: [], folder: null },
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] },
  "/api/v1/plugins/agents": { rows: [] },
  "/api/v1/catalog": { tools: [] },
};

describe("who is on the console team", () => {
  it("only a person holding this console's team role", () => {
    expect(isTeam(ADMIN_ME)).toBe(true);
    expect(isTeam(VIEWER)).toBe(false);
    expect(isTeam(NOBODY)).toBe(false);
    expect(isTeam(undefined)).toBe(false);
    expect(isTeam({ ...ADMIN_ME, team_role: "house_admin" })).toBe(false);
    expect(isTeam({ ...VIEWER, roles: ["reader", "house_admin"], team_role: "house_admin" })).toBe(true);
  });
});

describe("Home by role", () => {
  it("the team sees Now and the tools it can add", async () => {
    mockApi(EMPTY);
    openAt("/");
    expect(await screen.findByText(/Add one from the list below/)).toBeInTheDocument();
    expect(screen.getAllByText("Now").length).toBeGreaterThan(0);
  });
});

describe("a refusal of the server", () => {
  it("a server refusal of a team page (roles changed since the page was drawn) is shown in its words", async () => {
    mockApi({ ...EMPTY, "/api/v1/settings/tags": () => ({ status: 403, body: { error: "Only the console team changes the tag rules." } }) });
    openAt("/settings/tags");
    expect(await screen.findByText(/Only the console team changes the tag rules/)).toBeInTheDocument();
  });
});

describe("who is signed in, by role", () => {
  it.each([[ADMIN_ME, "Admin"], [{ ...ADMIN_ME, identity: "owner" }, "Admin account"]])(
    "the card under the menu says the roles (%#)", async (me, words) => {
      mockApi({ ...EMPTY, "/api/v1/me": me });
      openAt("/");
      await waitFor(() => expect(screen.getAllByText(words).length).toBeGreaterThan(0));
    });
});
