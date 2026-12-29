import { screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { cleanUpdates } from "@/lib/updates";

// A damaged settings file: one plain line on every page, and one on Settings > Updates.

afterEach(() => vi.unstubAllGlobals());

const BASE = { "/api/v1/plugins": { plugins: [], registered: [] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };
const LINE = "Settings file /etc/example/settings.toml: port must be a number. The console runs on its last good settings until the file is put right and the console restarted.";
const VIEW = { check: "off", channel: "edge", sample: false, running: null, console: "0.1.0", problem: null, checked_at: null, reached: null,
  why: "", offer: null, command: "", by_apt: false };

describe("a damaged settings file", () => {
  it.each(["/", "/settings/appearance"])("is said once on %s, in the server's words", async (path) => {
    mockApi({ ...BASE, "/api/v1/me": { ...ADMIN_ME, settings_problem: LINE } });
    openAt(path);
    expect(await screen.findByTestId("settings-problem")).toHaveTextContent(LINE);
    expect(screen.getAllByText(LINE)).toHaveLength(1);
  });

  it.each([undefined, "", null, { odd: 1 }])("shows no line for %s", async (settings_problem) => {
    mockApi({ ...BASE, "/api/v1/me": { ...ADMIN_ME, settings_problem } });
    openAt("/settings/appearance");
    await waitFor(() => expect(screen.getAllByText(ADMIN_ME.person.name).length).toBeGreaterThan(0));
    expect(screen.queryByTestId("settings-problem")).toBeNull();
  });

  it("the choices on Settings > Updates say when their own file is damaged", async () => {
    const words = "Settings file /var/example/updates.json: it is empty. The last good choices are used; picking one below writes a good file.";
    mockApi({ ...BASE, "/api/v1/me": ADMIN_ME, "/api/v1/updates": { ...VIEW, file_problem: words } });
    openAt("/settings/updates");
    expect(await screen.findByText(words)).toBeVisible();
    expect(screen.getByRole("radio", { name: /^Edge/ })).toBeChecked();
    expect(cleanUpdates({ ...VIEW, file_problem: ["x"] }).file_problem).toBeNull();
  });
});
