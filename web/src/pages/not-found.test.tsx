import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";

// A link to something that is not there, with a made-up tool, Beds: a plain page or card with
// a way back, never silence and never only "Try again".

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const BEDS = { id: "beds", name: "Beds", version: "1.0.0", answering: true, section: { label: "Beds" },
  tabs: [{ key: "list", label: "Bed list", kind: "list", source: "/v1/pages/list" }], request_types: [], agents: [], now_checks: [] };
const row = (t: string) => ({ key: t.toLowerCase(), title: t, status: "Planted", tone: "ok", open: `/v1/pages/rows/${t.toLowerCase()}` });
const LIST = (...names: string[]) => ({ contract: "v1", kind: "list", title: "Garden beds", empty: "None.", rows: names.map(row) });
const DETAIL = { contract: "v1", kind: "detail", title: "A bed", facts: [{ label: "Crop", value: "Leeks" }] };
const READER = { ...ADMIN_ME, roles: ["reader"] };

const world = (extra: Record<string, Answer> = {}) => mockApi({ "/api/v1/plugins": { plugins: [BEDS], registered: [], folder: null },
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] },
  "/api/v1/catalog": { tools: [] }, "/api/v1/plugins/beds/pages/list": LIST("North", "South"), "/api/v1/plugins/beds/pages/rows/": DETAIL,
  "/api/v1/plugins/nobody/settings": () => ({ status: 404, body: { error: "This tool is not plugged in just now. It may still be starting, or it was removed." } }), ...extra });
const ways = () => within(screen.getByRole("navigation", { name: "Ways on" })).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")]);
const notHere = () => screen.findByRole("heading", { name: "Not here", level: 1 });
const HOME = ["Go home", "/app/"], TOOLS = ["See every tool", "/app/services"], TO_BEDS = ["Go to Beds", "/app/p/beds/list"];

describe("A page that is not there", () => {
  it.each([
    ["/no/such/page", [HOME]], ["/p/beds", [HOME]], ["/example", [HOME]],
    ["/p/nobody/list", [TOOLS, HOME]], ["/p/beds/nothing", [TO_BEDS, TOOLS, HOME]],
    ["/agents/nobody/x", [TOOLS, HOME]], ["/agents/beds/x", [TO_BEDS, TOOLS, HOME]], ["/settings/tools/nobody", [TOOLS, HOME]],
  ])("%s says Not here and links the ways on", async (path, links) => {
    world();
    openAt(path);
    await notHere();
    expect(ways()).toEqual(links);
  });

  it("a reader is not sent to Services, and a tool that is there is named", async () => {
    world({ "/api/v1/me": READER, "/api/v1/plugins": { plugins: [BEDS] } });
    openAt("/p/beds/nothing");
    await notHere();
    expect(screen.getByText(/^Beds has no such page/)).toBeInTheDocument();
    expect(ways()).toEqual([TO_BEDS, HOME]);
  });
});

describe("A link to a record", () => {
  it("that is not in the list says so once the list has been read again, and the way back clears the address", async () => {
    const calls = world();
    openAt("/p/beds/list?q=o&open=attic");
    const note = await screen.findByTestId("record-missing");
    expect(note).toHaveTextContent("The link opens “attic”, which is not here.");
    expect(calls.filter((c) => c.url.endsWith("/pages/list"))).toHaveLength(2);
    expect(screen.getByRole("list", { name: "Garden beds" })).toBeInTheDocument();
    await userEvent.click(within(note).getByRole("button", { name: "Back to Garden beds" }));
    expect(screen.queryByTestId("record-missing")).toBeNull();
    expect(window.location.search).toBe("?q=o");
  });

  it("made since the list was read opens, with nothing said about it missing", async () => {
    let n = 0;
    world({ "/api/v1/plugins/beds/pages/list": () => ({ body: n++ ? LIST("North", "Attic") : LIST("North") }) });
    openAt("/p/beds/list?open=attic");
    expect(await screen.findByText("Leeks")).toBeInTheDocument();
    expect(screen.queryByTestId("record-missing")).toBeNull();
  });

  it("with a very long name is cut, and an empty list says it too", async () => {
    world({ "/api/v1/plugins/beds/pages/list": LIST() });
    openAt("/p/beds/list?open=" + "x".repeat(500));
    expect(await screen.findByTestId("record-missing")).toHaveTextContent("“" + "x".repeat(80) + "…”");
  });

  it.each([
    [404, { error: "Beds: it has no such page", details: "HTTP 404" }, null], [410, { error: "Beds: dug up in May" }, "Beds: dug up in May"],
  ])("whose card answers %s says it is gone, and Back reads the list again", async (status, body, words) => {
    let gone = false;
    world({ "/api/v1/plugins/beds/pages/list": () => ({ body: gone ? LIST("North") : LIST("North", "South") }),
      "/api/v1/plugins/beds/pages/rows/": () => { gone = true; return { status, body }; } });
    openAt("/p/beds/list?open=south");
    const card = await screen.findByTestId("record-gone");
    expect(card).toHaveTextContent("Not here any more");
    if (words) expect(card).toHaveTextContent(words); else expect(card).not.toHaveTextContent("no such page");
    await userEvent.click(within(card).getByRole("button", { name: "Back to Garden beds" }));
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    await waitFor(() => expect(screen.queryByText("South")).toBeNull());
    expect(window.location.search).toBe("");
    expect(screen.queryByTestId("record-missing")).toBeNull();
  });

  it("whose tool is only restarting stays a failed read, never gone", async () => {
    world({ "/api/v1/plugins/beds/pages/rows/": () => ({ status: 404, body: { error: "This tool is not plugged in just now. It may still be starting, or it was removed." } }) });
    openAt("/p/beds/list?open=south");
    expect(await screen.findByTestId("tool-failed")).toHaveTextContent("It may still be starting");
    expect(screen.queryByTestId("record-gone")).toBeNull();
  });
});
