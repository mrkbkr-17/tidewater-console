import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, openNeed } from "@/components/blocks/ops-testkit";
import { pluginAgentRows, pluginTabs } from "@/lib/plugins";
import { buildSections } from "@/shell/nav";

// The plug-in loader in the console (contract v1): a made-up tool, "Lamps", plugged in.
const LAMPS = {
  id: "lamps", name: "Lamps", version: "1.0.0", answering: true,
  tabs: [{ key: "lamps", label: "Lamps", kind: "list", source: "/v1/pages/lamps" },
    { key: "lamps-new", label: "New lamp", kind: "form", source: "/v1/pages/new" }],
  request_types: [], agents: [{ key: "lamp-check", label: "Lamp check" }], now_checks: [{ key: "lamps", label: "Lamps" }],
};
const LIST = {
  contract: "v1", kind: "list", title: "Lamps", line: "Every lamp in the house.", empty: "No lamps.",
  actions: [{ key: "new", label: "New lamp", form: "/v1/forms/lamp", primary: true }],
  rows: [{ key: "hall", title: "Hall", status: "Off", tone: "attention", open: "/v1/pages/lamps/hall", details: "lamp-hall-01" }],
};
const DETAIL = {
  contract: "v1", kind: "detail", title: "Hall", status: "Off", tone: "attention", facts: [{ label: "Room", value: "hall" }],
  history: [], actions: [{ key: "remove", label: "Remove", plan: { action: "delete", lamp: "hall" }, confirm_name: "hall" }],
};
const FORM = {
  contract: "v1", kind: "form", title: "New lamp", fields: [{ key: "room", label: "Room", kind: "text", required: true }],
  submit: { label: "Show the plan", plan: { action: "create" } },
};
const PLAN = { status: "planned", plan: { room: "kitchen", seal: "s" }, summary: ["  1. CreateLamp room=kitchen", "  2. SwitchOn"], notes: [], confirm_name: null };

afterEach(() => vi.unstubAllGlobals());

function api(extra: Record<string, unknown> = {}) {
  return mockApi({
    "/api/v1/plugins": { plugins: [LAMPS], registered: [{ id: "lamps", name: "Lamps", state: "ok", reasons: [], version: "1.0.0", address: "http://127.0.0.1:21101", tabs: 2, checked_at: null }], folder: "/plugins.d" },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [{ plugin: "lamps", key: "lamp-check", label: "Lamp check", tone: "attention", tab: "lamps" }] },
    "/api/v1/plugins/lamps/pages/lamps/hall": DETAIL,
    "/api/v1/plugins/lamps/pages/lamps": LIST,
    "/api/v1/plugins/lamps/pages/new": FORM,
    "/api/v1/plugins/lamps/forms/lamp": FORM,
    "POST /api/v1/plugins/lamps/plan": PLAN,
    "POST /api/v1/plugins/lamps/apply": { status: "done", result: { read_back: "on" } },
    ...extra,
  });
}

describe("plug-ins", () => {
  it("gives each tool its own menu entry with its tabs inside, and its agents under Agents", () => {
    const tabs = pluginTabs({ plugins: [LAMPS as never, { ...LAMPS, id: "fans", name: "Fans", section: { label: "Fans" },
      tabs: [{ key: "fans", label: "Fans", kind: "list", source: "/v1/pages/fans" }] } as never] });
    expect(tabs.map((t) => t.to)).toEqual(["/p/lamps/lamps", "/p/lamps/lamps-new", "/p/fans/fans"]);
    const sections = buildSections([], [...tabs, { plugin: "lamps", sectionLabel: "Lamps", key: "x", label: "X", to: "nowhere" }]);
    expect(sections.map((s) => s.label)).toEqual(["Lamps", "Fans"]);
    expect(sections[0].tabs.map((t) => t.label)).toEqual(["Lamps", "New lamp"]);
    const [row] = pluginAgentRows([{ plugin: "lamps", key: "lamp-check", label: "Lamp check", tone: "broken", tab: "lamps" }]);
    expect(row).toMatchObject({ dot: "failed", words: "Failed", to: "/agents/lamps/lamp-check" });
  });

  it("draws a list page, opens a row in a pop-up card, and a removal needs the name typed back", async () => {
    const calls = api({ "POST /api/v1/plugins/lamps/plan": { ...PLAN, plan: { lamp: "hall", seal: "d" }, summary: "DeleteLamp hall", confirm_name: "hall" } });
    openAt("/p/lamps/lamps");
    expect(await screen.findByRole("heading", { name: "Lamps", level: 1 })).toBeInTheDocument();
    expect(await screen.findByText("lamp-hall-01")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /Lamp check/ })).toHaveAttribute("href", "/app/agents/lamps/lamp-check");
    await userEvent.click(screen.getByRole("button", { name: /Hall/ }));
    const panel = await screen.findByTestId("sheet");
    expect(await within(panel).findByText("Room")).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole("button", { name: "Remove" }));
    expect(await screen.findByLabelText("The plan")).toHaveTextContent("DeleteLamp hall");
    const go = screen.getByRole("button", { name: "Make these changes" });
    expect(go).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Type hall to confirm"), "hall");
    await userEvent.click(go);
    await waitFor(() => expect(calls).toContainEqual({ url: "/api/v1/plugins/lamps/apply", method: "POST", body: { plan: { lamp: "hall", seal: "d" }, confirm: "hall" } }));
    expect(await screen.findByText(/Read back after the change/)).toBeInTheDocument();
  });


  it("draws a page's links (another site in a new window, another page in a pop-up card) and copy boxes", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    api({
      "/api/v1/plugins/lamps/pages/lamps/hall": { ...DETAIL, links: [
        { key: "maker", label: "Maker's page", url: "https://example.com/bulbs/b1", new_window: true },
        { key: "reach", label: "How to reach it", open: "/v1/pages/lamps/hall/reach" },
        { key: "bad", label: "Sneaky", url: "javascript:alert(1)" },
        { key: "far", label: "Far away", open: "https://elsewhere.test/x" },
      ] },
      "/api/v1/plugins/lamps/pages/lamps/hall/reach": { contract: "v1", kind: "detail", title: "Reach", facts: [
        { label: "Address", value: "lamp://house/hall", copy: true },
        { label: "Commands", value: "lamps status hall\nlamps switch hall --on", copy: true, details: "read, switch on" },
        { label: "Who", value: "Everyone" }] },
    });
    openAt("/p/lamps/lamps");
    await userEvent.click(await screen.findByRole("button", { name: /Hall/ }));
    const panel = await screen.findByTestId("sheet");
    const out = await within(panel).findByRole("link", { name: /Maker's page/ });
    expect(out).toHaveAttribute("href", "https://example.com/bulbs/b1");
    expect(out).toHaveAttribute("target", "_blank");
    expect(out.getAttribute("rel")).toContain("noopener");
    expect(within(panel).queryByText("Sneaky")).toBeNull();
    expect(within(panel).queryByText("Far away")).toBeNull();
    await userEvent.click(within(panel).getByRole("button", { name: /How to reach it/ }));
    const sheets = await screen.findAllByTestId("sheet");
    const card = sheets[sheets.length - 1];
    expect(within(card).getByRole("heading", { name: "How to reach it" })).toBeInTheDocument();
    const boxes = await within(card).findAllByTestId("copy-box");
    expect(boxes).toHaveLength(2);
    expect(boxes[1].querySelector("pre")?.textContent).toBe("lamps status hall\nlamps switch hall --on");
    expect(within(card).getByText("Everyone")).toBeInTheDocument();
    await userEvent.click(within(card).getByRole("button", { name: "Copy Commands" }));
    expect(writeText).toHaveBeenCalledWith("lamps status hall\nlamps switch hall --on");
    expect(await within(card).findByText("Copied")).toBeInTheDocument();
    // In place of the row's card, not on top of it (one card), with Back to the row.
    expect(screen.getAllByTestId("sheet")).toHaveLength(1);
    await userEvent.click(within(card).getByRole("button", { name: /Back to Hall/ }));
    expect(await within(await screen.findByTestId("sheet")).findByRole("button", { name: /How to reach it/ })).toBeInTheDocument();
  });
  it("a paid change shows its price first and the confirm button repeats it", async () => {
    api({ "POST /api/v1/plugins/lamps/plan": { ...PLAN, plan: { lamp: "hall", seal: "d" }, summary: "TurnOnMetering hall",
      cost: "About $4.80 a month, billed by the maker, until you turn it off.", confirm_label: "Turn on for $4.80 a month" } });
    openAt("/p/lamps/lamps");
    await userEvent.click(await screen.findByRole("button", { name: /Hall/ }));
    await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: "Remove" }));
    expect(await screen.findByTestId("plan-cost")).toHaveTextContent("About $4.80 a month");
    expect(screen.getByRole("button", { name: "Turn on for $4.80 a month" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Make these changes" })).toBeNull();
  });
  it("a refused Delete keeps its card open and says why, with no Working out line left", async () => {
    api({ "POST /api/v1/plugins/lamps/plan": () => ({ status: 422, body: { error: "Lamps: Hall still has 2 grants; remove them under Access first." } }) });
    openAt("/p/lamps/lamps");
    await userEvent.click(await screen.findByRole("button", { name: /Hall/ }));
    await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: "Remove" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Hall still has 2 grants");
    // Amber (needs attention), not red (broken).
    expect(screen.getByRole("alert")).toHaveAttribute("data-tone", "warn");
    expect(screen.getByRole("alert").className).toContain("text-warn");
    const card = screen.getByTestId("sheet");
    expect(within(card).queryByText(/Working out the exact changes/)).not.toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Make these changes" })).not.toBeInTheDocument();
    await userEvent.click(within(card).getAllByRole("button", { name: "Close" }).at(-1)!);
    await waitFor(() => expect(screen.queryByTestId("sheet")).not.toBeInTheDocument());
  });
  it("a plan that breaks (the tool not answering) stays red", async () => {
    api({ "POST /api/v1/plugins/lamps/plan": () => ({ status: 502, body: { error: "Lamps did not answer." } }) });
    openAt("/p/lamps/lamps");
    await userEvent.click(await screen.findByRole("button", { name: /Hall/ }));
    await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: "Remove" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Lamps did not answer.");
    expect(screen.getByRole("alert")).toHaveAttribute("data-tone", "crit");
  });
  it("field problems on an action with no form stay in its card, listed", async () => {
    api({ "POST /api/v1/plugins/lamps/plan": () => ({ status: 422, body: { error: "Lamps: refused", fields: { grants: "remove the 2 grants first" } } }) });
    openAt("/p/lamps/lamps");
    await userEvent.click(await screen.findByRole("button", { name: /Hall/ }));
    await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: "Remove" }));
    const card = await screen.findByTestId("sheet");
    expect(await within(card).findByText("Remove the 2 grants first.")).toBeInTheDocument();
    expect(within(card).getByRole("alert")).toHaveTextContent("Lamps: refused");
    expect(within(card).queryByText(/Working out the exact changes/)).not.toBeInTheDocument();
  });
  it("a form becomes a plan, then the change, and refusals show by the field", async () => {
    let first = true;
    const calls = api({
      "POST /api/v1/plugins/lamps/plan": () => {
        if (first) { first = false; return { status: 422, body: { error: "Lamps: refused", fields: { room: "no such room" } } }; }
        return { body: PLAN };
      },
    });
    openAt("/p/lamps/lamps-new");
    await userEvent.click(await screen.findByRole("button", { name: "Show the plan" }));
    expect(await screen.findByText("Fill this in.")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Room"), "attic");
    await userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
    expect(await screen.findByText("No such room.")).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("Room"));
    await userEvent.type(screen.getByLabelText("Room"), "kitchen");
    await userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
    expect(calls).toContainEqual({ url: "/api/v1/plugins/lamps/plan", method: "POST", body: { action: "create", fields: { room: "kitchen" } } });
    await userEvent.click(await screen.findByRole("button", { name: "Make these changes" }));
    await waitFor(() => expect(calls).toContainEqual({ url: "/api/v1/plugins/lamps/apply", method: "POST", body: { plan: { room: "kitchen", seal: "s" } } }));
  });

  it("says plainly when the apply is held by another step", async () => {
    api({ "POST /api/v1/plugins/lamps/apply": { status: "held", message: "Waiting for the owner's yes." } });
    openAt("/p/lamps/lamps");
    await userEvent.click(await screen.findByRole("button", { name: "New lamp" }));
    await userEvent.type(await screen.findByLabelText("Room"), "kitchen");
    await userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
    await userEvent.click(await screen.findByRole("button", { name: "Make these changes" }));
    expect(await screen.findAllByText("Waiting for the owner's yes.")).not.toHaveLength(0);
  });

  it("a tool's Needs you item joins Home's one feed and its count; its answer can bring a plan", async () => {
    const calls = api({
      "/api/v1/plugins/needs": { total: 1, not_answering: [], items: [{ id: "off:hall", plugin: "lamps", plugin_name: "Lamps",
        title: "The hall lamp is off", why: "Switched off last night.", own_words: false, snooze: true,
        choices: [{ key: "on", label: "Switch it on", what: "Shows the plan first.", suggested: true }, { key: "later", label: "Not now", what: "Hides it for a day." }] }] },
      "POST /api/v1/plugins/lamps/needs/off%3Ahall/answer": { ...PLAN, status: "plan" },
    });
    openAt("/");
    expect(await screen.findByText("The hall lamp is off")).toBeInTheDocument();
    expect(screen.getByText(/One thing needs you/)).toBeInTheDocument();
    expect(screen.getByTestId("needs-pill")).toHaveTextContent("1 needs you");
    await openNeed("The hall lamp is off");
    expect(screen.getByRole("radio", { name: "Switch it on" })).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Answer" }));
    await waitFor(() => expect(calls).toContainEqual({ url: "/api/v1/plugins/lamps/needs/off%3Ahall/answer", method: "POST", body: { choice: "on" } }));
    expect(await screen.findByLabelText("The plan")).toHaveTextContent("CreateLamp room=kitchen");
  });

  it("Operate > Services lists every registration, and a refused one says why", async () => {
    api({ "/api/v1/plugins": { plugins: [], folder: "/plugins.d", registered: [{ id: "bad", name: "bad", state: "refused", version: null, address: null, tabs: 0, checked_at: null,
        reasons: ["a plug-in has one menu entry of its own (section), never several"] }] } });
    openAt("/services");
    expect(await screen.findByText("Registered tools")).toBeInTheDocument();
    expect(screen.getByText(/one menu entry of its own/)).toBeInTheDocument();
    expect(screen.getAllByText("1 refused").length).toBeGreaterThan(0);
  });

  it("Home shows each tool as a hero card with its big number, small tiles and chart, and joins every tool's checks", async () => {
    const withOverview = { ...LAMPS, tabs: [...LAMPS.tabs, { key: "lamps-overview", label: "Overview", kind: "summary", source: "/v1/pages/overview" }] };
    api({
      "/api/v1/plugins": { plugins: [withOverview], registered: [{ id: "lamps", name: "Lamps", state: "ok", reasons: [], version: "1.0.0", address: "x", tabs: 3, checked_at: null }], folder: "/plugins.d" },
      "/api/v1/plugins/lamps/pages/overview": {
        kind: "summary", title: "Overview",
        cards: [{ label: "Lamps", value: 42 }, { label: "Encrypted", value: 11, of: 12 }],
        charts: [{ key: "w", title: "Power used", unit: "W", series: [{ label: "All", points: [["2026-12-01", 1], ["2026-12-02", 2]] }] }],
        checks: [{ label: "Bulbs", tone: "broken", line: "Two bulbs failed." }],
      },
    });
    openAt("/");
    const hero = await screen.findByLabelText("Lamps", { selector: "section" });
    expect(await within(hero).findByText("42")).toBeInTheDocument();
    expect(within(hero).getByLabelText("Encrypted: 11 of 12")).toBeInTheDocument();
    expect(within(hero).getByRole("img", { name: "Power used trend" })).toBeInTheDocument();
    expect(await screen.findByText("Lamps · Bulbs")).toBeInTheDocument();
    expect(screen.getByText("Health checks passing")).toBeInTheDocument();
  });
});
