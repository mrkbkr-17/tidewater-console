import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";

// "Look in another region" on a tool's page, and a tool's own steps on AWS at the address its three setup screens send (`open`). A made-up tool, Moon.

afterEach(() => vi.unstubAllGlobals());
const API = "/api/v1/plugins/moon";
const me = { ...ADMIN_ME, roles: ["tidewater_admin"], team_role: "tidewater_admin" };
const at = (more: Record<string, Answer>, settings = true) => mockApi({ "/api/v1/me": me,
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] },
  "/api/v1/plugins": { plugins: [{ id: "moon", name: "Moon", version: "1.0.0", answering: true, section: { label: "Moon" }, settings, request_types: [], tabs: [{ key: "home", label: "Overview", kind: "list", source: "/v1/pages/home" }] }] },
  ...more });
const NONE = { contract: "v1", kind: "list", title: "Moons", rows: [], none: { title: "There is no moon in this region.", more: [{ label: "Look in another region", go: "region" }, { label: "Later", go: "a-word-of-tomorrow" }] } };
const SCREEN = { screen: { title: "Moon", state: "connected", pill: null, note: null, cards: [{ key: "account", title: "AWS account", rows: [
  { key: "region", label: "Region", line: "us-east-1", button: { label: "Change", goes: "which-warehouse" } }] }] } };
const STEPS = { contract: "v1", kind: "detail", title: "Steps", facts: [], aws_steps: { version: 1, account: "managed", steps: [{ title: "Open the made-up page." }] } };

it("Look in another region opens the tool's region in Settings; a word this console does not know is not drawn", async () => {
  at({ [`${API}/pages/home`]: NONE, [`${API}/setup/screen`]: SCREEN, [`${API}/settings`]: () => ({ status: 404, body: { error: "None." } }) });
  openAt("/p/moon/home");
  await userEvent.click(await screen.findByRole("link", { name: "Look in another region" }));
  expect(window.location.pathname + window.location.hash).toBe("/app/settings/tools/moon#region");
  await waitFor(() => expect(screen.getByRole("button", { name: "Change: Region" })).toHaveFocus());
  expect(screen.queryByText("Later")).toBeNull();
});

it("it is not drawn for a tool without settings", async () => {
  at({ [`${API}/pages/home`]: NONE }, false);
  openAt("/p/moon/home");
  expect(await screen.findByText("There is no moon in this region.")).toBeInTheDocument();
  expect(screen.queryByText("Look in another region")).toBeNull();
});

const queries = (open: unknown) => ({ state: "todo", title: "Everyone's queries", warehouse: { value: "a" }, open, steps: [{ key: "run", title: "The older step", line: "Run it.", buttons: [] }] });
it("See everyone's queries: the tool's steps on AWS, else the older ones, also for an address the console does not follow", async () => {
  at({ [`${API}/setup/queries`]: queries("/v1/pages/aws/queries?warehouse=a"), [`${API}/pages/aws/queries`]: STEPS });
  const one = openAt("/settings/tools/moon/queries");
  expect(await screen.findByText("Open the made-up page.")).toBeInTheDocument();
  expect(screen.queryByText("The older step")).toBeNull();
  one.unmount();
  const calls = at({ [`${API}/setup/queries`]: queries("https://example.com/x") });
  openAt("/settings/tools/moon/queries");
  expect(await screen.findByText("The older step")).toBeInTheDocument();
  expect(calls.some((c) => c.url.includes("example.com"))).toBe(false);
});

it("a refused copy leaves the text of that very button selected, also one that stands nowhere on the page", async () => {
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("not allowed"));
  const copy = (key: string) => ({ key, title: "Step " + key, text: "line of " + key, buttons: [{ label: "Copy " + key, copy: "line of " + key }] });
  at({ [`${API}/setup/queries`]: { state: "todo", title: "Everyone's queries", warehouse: { value: "a" }, steps: [copy("one"), copy("two")], buttons: [{ label: "Copy all", copy: "both lines" }] } });
  openAt("/settings/tools/moon/queries");
  for (const [name, text] of [["Copy one", "line of one"], ["Copy two", "line of two"], ["Copy all", "both lines"]]) {
    await userEvent.click(await screen.findByRole("button", { name }));
    await waitFor(() => expect(window.getSelection()?.toString()).toBe(text));
  }
  expect(screen.queryByText("Copied.")).toBeNull();
});

it("Which one to look after: the steps stand under the reason", async () => {
  at({ [`${API}/setup/warehouse`]: { state: "wrong", title: "Which moon?", heading: "AWS has not started it yet.", line: "Open it once.", region: { value: "us-east-1", choices: [] }, account: {}, open: "/v1/pages/aws/start?region=us-east-1" }, [`${API}/pages/aws/start`]: STEPS });
  openAt("/settings/tools/moon/pick");
  expect(await screen.findByText("Open the made-up page.")).toBeInTheDocument();
  expect(screen.getByText("AWS has not started it yet.")).toBeInTheDocument();
});
