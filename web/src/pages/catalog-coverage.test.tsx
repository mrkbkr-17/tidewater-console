import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { cleanCatalog } from "@/components/blocks/tool-catalog";

// The tools list on Operate > Services and Home with made-up tools: plugged in, not plugged in, a published list that
// could not be reached (a private repository answers 404), odd answers and long lists.
const tool = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: `Tidewater ${id[0].toUpperCase()}${id.slice(1)}`,
  what: `Made-up ${id}.`, state: "coming", steps: [], ...extra });
const LAMPS = tool("lamps", { state: "installed", version: "1.2.0" });
const FANS = tool("fans", { state: "not_answering" });
const BELLS = tool("bells", { state: "refused" });
const KITES = tool("kites", { state: "available", version: "0.3.0", steps: [{ say: "Install its command:", command: "uv tool install kites" },
  { say: "Then open Services again.", command: "" }] });
const BOATS = tool("boats", { paid: true });   // an older published list may still say so: nothing shows it
const OARS = tool("oars");

afterEach(() => vi.unstubAllGlobals());

/** The tools that are here, as the same server names them beside its list of all tools. */
const HERE: Record<string, string> = { installed: "ok", not_answering: "down", starting: "starting", refused: "refused" };
const hereOf = (catalog: unknown) => {
  const tools = (catalog as { tools?: unknown } | null)?.tools;
  return (Array.isArray(tools) ? tools : []).filter((t) => HERE[t?.state])
    .map((t) => ({ id: t.id, name: t.name, state: HERE[t.state], reasons: [], version: null, address: null, tabs: 0, checked_at: null }));
};

function api(catalog: unknown, extra: Record<string, unknown> = {}) {
  return mockApi({
    "/api/v1/plugins": { plugins: [], registered: hereOf(catalog), folder: "/plugins.d" },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [] },
    "/api/v1/catalog": catalog,
    ...extra,
  });
}

async function card(name = "Tools you can add") {
  const c = within((await screen.findByRole("heading", { name })).closest("section") as HTMLElement);
  await waitFor(() => expect(c.queryByText(/^Loading the list of tools/)).toBeNull());
  return c;
}
const row = (c: ReturnType<typeof within>, name: string) => c.getByText(name).closest("div.border-t") as HTMLElement;

describe("plugged in and not plugged in", () => {
  it("shows each state in plain words with the count of plugged-in tools", async () => {
    api({ tools: [LAMPS, FANS, BELLS, KITES, OARS, BOATS], source: "built-in" });
    openAt("/services");
    const c = await card();
    expect(c.getByText("1 of 3 plugged in. Each one adds its own tabs and Home items.")).toBeInTheDocument();
    expect(within(row(c, "Tidewater Lamps")).getByText("Plugged in")).toBeInTheDocument();
    expect(within(row(c, "Tidewater Lamps")).getByText("1.2.0")).toBeInTheDocument();
    expect(within(row(c, "Tidewater Fans")).getByText("Not answering")).toBeInTheDocument();
    expect(within(row(c, "Tidewater Bells")).getByText("Refused")).toBeInTheDocument();
    expect(within(row(c, "Tidewater Kites")).getByText("Ready to add")).toBeInTheDocument();
    expect(within(row(c, "Tidewater Oars")).getByText("Coming")).toBeInTheDocument();
    expect(within(row(c, "Tidewater Boats")).getByText("Coming")).toBeInTheDocument();
    expect(c.queryByText(/paid|add-on/i)).toBeNull();
    // Only a tool that is ready to add has steps; nothing offers Install.
    expect(c.getAllByRole("button", { name: "How to add" })).toHaveLength(1);
    expect(c.queryByRole("button", { name: "Install" })).toBeNull();
  });

  it("none plugged in: says so", async () => {
    api({ tools: [KITES, OARS], source: "built-in" });
    openAt("/services");
    const c = await card();
    expect(c.getByText(/^None plugged in yet\./)).toBeInTheDocument();
  });

  it("every tool plugged in: counts them all", async () => {
    api({ tools: [LAMPS, { ...KITES, state: "installed" }], source: "built-in" });
    openAt("/services");
    const c = await card();
    expect(c.getByText(/^2 of 2 plugged in\./)).toBeInTheDocument();
    expect(c.queryByRole("button", { name: "How to add" })).toBeNull();
  });

  it("How to add opens the steps, a command in a copy box, a step without one as words only", async () => {
    api({ tools: [KITES], source: "built-in" });
    openAt("/services");
    const c = await card();
    const b = c.getByRole("button", { name: "How to add" });
    expect(b).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(b);
    expect(c.getByRole("button", { name: "Hide steps" })).toHaveAttribute("aria-expanded", "true");
    const steps = c.getAllByRole("listitem");
    expect(steps).toHaveLength(2);
    expect(within(steps[0]).getByText("uv tool install kites")).toBeInTheDocument();
    expect(within(steps[1]).queryByRole("button")).toBeNull();
    await userEvent.click(c.getByRole("button", { name: "Hide steps" }));
    expect(c.queryByRole("listitem")).toBeNull();
  });

  it("ready to add with no steps: says where the steps are missing, not a dead end", async () => {
    api({ tools: [tool("reels", { state: "available" })], source: "built-in" });
    openAt("/services");
    const c = await card();
    expect(c.queryByRole("button", { name: "How to add" })).toBeNull();
    expect(c.getByText(/The steps to add it are not in this list yet/)).toBeInTheDocument();
  });

  it("an empty list draws no card", async () => {
    api({ tools: [], source: "off" });
    openAt("/services");
    await screen.findByRole("heading", { level: 1 });
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole("heading", { name: "Tools you can add" })).toBeNull();
  });
});

describe("where the list came from", () => {
  it.each([
    ["published", /The list of released tools is checked once a day\./],
    ["built-in, not reached", /Built-in list: the published one could not be reached\./],
    ["published, not reached", /the newest published list could not be reached/],
  ])("%s", async (source, words) => {
    api({ tools: [KITES], source });
    openAt("/services");
    const c = await card();
    expect(c.getByText(words)).toBeInTheDocument();
  });

  it("built-in and a source this page does not know say nothing extra", async () => {
    for (const source of ["built-in", "somewhere new", 7]) {
      api({ tools: [KITES], source });
      const r = openAt("/services");
      const c = await card();
      expect(c.getByText(/^None plugged in yet\. Each tool adds its own tabs, Home items and Now lines when you add it\.$/)).toBeInTheDocument();
      r.unmount();
    }
  });

  it("the list could not be loaded: says so instead of leaving the page without it", async () => {
    api((() => ({ status: 502, body: { error: "The console could not read its tool list." } })) as unknown);
    openAt("/services");
    const c = await card();
    expect(c.getByRole("alert")).toHaveTextContent("The tool list could not be loaded: The console could not read its tool list.");
  });
});

describe("odd answers", () => {
  it("a state this page does not know draws as words, not a broken page", async () => {
    api({ tools: [tool("lamps", { state: "updating" }), KITES], source: "built-in" });
    openAt("/services");
    const c = await card();
    expect(within(row(c, "Tidewater Lamps")).getByText("updating")).toBeInTheDocument();
    expect(screen.queryByText(/Page failed to draw/)).toBeNull();
  });

  it("tools that are not a list, steps that are not a list, parts that are not text: what is sound is drawn", async () => {
    expect(cleanCatalog({ tools: "lamps" }).tools).toEqual([]);
    expect(cleanCatalog(null).tools).toEqual([]);
    api({ tools: [null, 4, { id: 5, name: "x" }, { ...KITES, steps: "uv tool install kites" }, { ...LAMPS, name: 12, what: null, version: 3 },
      { ...OARS, steps: [null, { say: 4 }, { say: "Wait for it.", command: 9 }] }, { ...OARS, id: "oars-2", name: "Tidewater Oars Two", state: "available",
        steps: [null, { say: 4 }, { say: "Wait for it.", command: 9 }] }], source: "built-in" });
    openAt("/services");
    const c = await card();
    expect(c.getByText("Tidewater Kites")).toBeInTheDocument();
    expect(c.getByText("lamps")).toBeInTheDocument();  // no name: its id
    expect(c.queryByRole("button", { name: "How to add" })).not.toBeNull();
    await userEvent.click(c.getByRole("button", { name: "How to add" }));
    expect(c.getAllByRole("listitem")).toHaveLength(1);
    expect(c.getByText("Wait for it.")).toBeInTheDocument();
    expect(screen.queryByText(/Page failed to draw/)).toBeNull();
  });

  it("the same id twice draws both rows without a key clash", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    api({ tools: [KITES, { ...KITES, name: "Tidewater Kites again" }], source: "built-in" });
    openAt("/services");
    const c = await card();
    expect(c.getByText("Tidewater Kites again")).toBeInTheDocument();
    expect(err.mock.calls.some((x) => String(x[0]).includes("same key"))).toBe(false);
    err.mockRestore();
  });
});

describe("long lists and long words", () => {
  const many = Array.from({ length: 50 }, (_, i) => tool(`t${String(i).padStart(2, "0")}`, { name: `Tidewater Tool ${i}`,
    state: i < 3 ? "installed" : i < 5 ? "available" : "coming", steps: i < 5 ? [{ say: "Run it.", command: `t${i} up` }] : [] }));

  it("Services draws all fifty, in the order given", async () => {
    api({ tools: many, source: "published" });
    openAt("/services");
    const c = await card();
    expect(c.getByText(/^3 of 3 plugged in\./)).toBeInTheDocument();
    const names = c.getAllByText(/^Tidewater Tool \d+$/).map((x) => x.textContent);
    expect(names).toHaveLength(50);
    expect(names[0]).toBe("Tidewater Tool 0");
    expect(names[49]).toBe("Tidewater Tool 49");
  });

  it("Home with tools plugged in folds the coming ones into one line with a link to them all", async () => {
    api({ tools: many, source: "published" }, {
      "/api/v1/plugins": { plugins: [{ id: "t00", name: "Tool 0", state: "ok", version: "1", contract: "v1", tabs: [] }], registered: [], folder: "/plugins.d" },
    });
    openAt("/");
    const c = await card();
    expect(c.getAllByText(/^Tidewater Tool \d+$/)).toHaveLength(5);
    const line = c.getByText(/^Coming:/);
    expect(line).toHaveTextContent("Coming: Tool 5, Tool 6");
    expect(line).toHaveTextContent("Tool 49.");
    expect(within(line).getByRole("link", { name: "See them all" })).toHaveAttribute("href", "/app/services");
  });

  it("Home with nothing plugged in lists every tool, coming ones too", async () => {
    api({ tools: [KITES, OARS], source: "built-in" });
    openAt("/");
    const c = await card();
    expect(c.getByText("Tidewater Oars")).toBeInTheDocument();
    expect(c.queryByText(/^Coming:/)).toBeNull();
  });

  it("Home leaves the card out for a person outside the console team", async () => {
    api({ tools: [KITES], source: "built-in" }, { "/api/v1/me": { ...ADMIN_ME, roles: ["reader"] } });
    openAt("/");
    await screen.findByRole("heading", { level: 1 });
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText("Tidewater Kites")).toBeNull();
  });

  it("long unbroken names, descriptions, versions and steps wrap inside the card", async () => {
    const long = "x".repeat(240);
    api({ tools: [tool("lamps", { name: "N".repeat(60), what: long, version: "v".repeat(20), state: "available",
      steps: [{ say: "s".repeat(200), command: "c".repeat(200) }] })], source: "built-in" });
    openAt("/services");
    const c = await card();
    expect(c.getByText("N".repeat(60)).className).toMatch(/break-words|break-all/);
    expect(c.getByText(long).className).toMatch(/break-words|break-all/);
    expect(c.getByText("v".repeat(20)).className).toMatch(/break-all|break-words/);
    await userEvent.click(c.getByRole("button", { name: "How to add" }));
    expect(c.getByText("s".repeat(200)).className).toMatch(/break-words|break-all/);
  });
});
