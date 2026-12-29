import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";

// One count of what needs a person: the open items, the same in the menu, on Home and in the header, whatever a tool's own count says.
const tool = (id: string, name: string) => ({ id, name, version: "1.0.0", answering: true, agents: [], request_types: [], now_checks: [],
  tabs: [{ key: "home", label: "Overview", kind: "summary", source: "/v1/pages/home" }, { key: "list", label: "List", kind: "list", source: "/v1/pages/list" }] });
const page = (count: number, bad = count) => ({ contract: "v1", kind: "summary", title: "Overview", head: { needs: count }, asks: { count, title: "Needs a look", line: "Health checks." },
  checks: [...Array.from({ length: bad }, (_, i) => ({ label: `Check ${i}`, tone: "attention", line: "Look here." })), { label: "Fine", tone: "ok", line: "Fine." }] });
const need = { id: "a", plugin: "lamps", plugin_name: "Lamps", title: "Lamp A is off", why: "Off.", choices: [{ key: "on", label: "On", what: "On.", suggested: true }, { key: "no", label: "No", what: "No." }] };

function api(me: object, pages: Record<string, object>, items: object[] = [], quiet: string[] = []) {
  const names: Record<string, string> = { lamps: "Lamps", fans: "Fans" };
  return mockApi({
    "/api/v1/me": me,
    "/api/v1/plugins": { plugins: Object.keys(pages).map((id) => tool(id, names[id])), registered: [], folder: "/plugins.d" },
    "/api/v1/plugins/needs": { items, total: items.length, not_answering: quiet },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] },
    ...Object.fromEntries(Object.entries(pages).flatMap(([id, p]) => [[`/api/v1/plugins/${id}/pages/home`, p],
      [`/api/v1/plugins/${id}/pages/list`, { contract: "v1", kind: "list", title: "List", rows: [] }]])),
  });
}
const badge = () => screen.getAllByRole("link", { name: /^Home/ })[0];
afterEach(() => vi.unstubAllGlobals());

it("the console's admins: the items only, whatever a tool's own count says", async () => {
  api(ADMIN_ME, { lamps: page(4) }, [need]);
  openAt("/");
  expect(await screen.findByText("One thing needs you.")).toBeInTheDocument();
  expect(badge()).toHaveTextContent("1");
  expect(within(screen.getByLabelText("Lamps")).getByRole("link", { name: "Open Lamps" })).toHaveAttribute("href", "/app/p/lamps/home");
});

it("a tool still too slow for its first question is not said to be quiet, and nothing is said to be clear", async () => {
  const world = { "/api/v1/me": ADMIN_ME, "/api/v1/plugins": { plugins: [tool("lamps", "Lamps")], registered: [], folder: "/plugins.d" },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/plugins/lamps/pages/home": page(0) };
  mockApi({ ...world, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [], starting: ["Lamps"] } });
  const one = openAt("/");
  await waitFor(() => expect(document.querySelector("#needs-you")).toHaveTextContent("Loading…"));
  expect(screen.queryByText(/Not answering just now/)).toBeNull();
  expect(screen.queryByText("Nothing needs you right now.")).toBeNull();
  expect(screen.queryByText("All clear")).toBeNull();
  one.unmount();
  mockApi({ ...world, "/api/v1/plugins/needs": { items: [need], total: 1, not_answering: [], starting: ["Lamps"] } });
  openAt("/");
  expect(await screen.findByText("One thing needs you.")).toBeInTheDocument();
  expect(document.querySelector("#needs-you")).toHaveTextContent("Loading…");
});
