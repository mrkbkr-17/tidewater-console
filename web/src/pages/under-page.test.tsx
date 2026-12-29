import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { lasting, placeOf } from "@/lib/paged";

// A list under a row, as a page of its own (contract section 4, "A list under a row" and "A list by day"), with a made-up tool, Mill.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const TOOL = { id: "mill", name: "Mill", version: "1.0.0", answering: true, section: { label: "Mill" }, request_types: [], agents: [], now_checks: [],
  tabs: [{ key: "turns", label: "Turns", kind: "list", source: "/v1/pages/turns" }] };
const PAGES = "/api/v1/plugins/mill/pages", WHEEL = "/v1/pages/turns/t3/wheel";
const row = (n: number) => ({ key: `t${n}`, title: `Tom Lind turned wheel ${n}`, status: "Done", tone: "ok", open: `/v1/pages/turns/t${n}`, side: "today" });
const day = (key: string, clock: string, flag?: object) => ({ key, label: `Day ${key}`, line: "2 turns", clock, ...(flag && { flag }) });
// With a head, as CloudTrail sends it: panels that only lead on do not make the card a page of its own.
const CARD = { contract: "v1", kind: "detail", title: "One turn", head: { fresh: { label: "As of 14:05 UTC" } }, facts: [], board: [{ panels: [{ kind: "cards", title: "Find the cause", items: [
  { title: "Everything that happened to this wheel", figures: [], line: "wheel 3, by day", button: { label: "Open", open: WHEEL } },
  { title: "Everything this person did", figures: [], line: "Only an admin can open this." }] }] }] };

function wheel(url: string) {
  const q = new URLSearchParams(url.split("?")[1] || ""), days = q.get("days") || "7", reading = days === "90" && !q.get("stop");
  const came = { title: "You came from this turn", items: [{ title: "Tom Lind turned wheel 3", figures: [], line: "Today", button: { label: "Show it in the list", in_place: true, open: `${WHEEL}?days=7&page=1` } }] };
  const wait = { items: [reading ? { title: "Reading 90 days…", figures: [], line: "A while.", button: { label: "Stop", in_place: true, open: `${WHEEL}?days=90&stop=1` } } : { title: "This read was stopped.", figures: [], line: "None are shown." }] };
  return { body: { contract: "v1", kind: "list", title: "Everything that happened to this wheel", line: "wheel 3.", search: false, noun: { one: "turn", many: "turns" }, empty: "Not read.",
    board: [{ panels: [{ kind: "cards", ...came }] }, ...(days === "90" ? [{ panels: [{ kind: "cards", ...wait }] }] : [])],
    rows: days === "90" ? [] : [{ ...row(1), day: day("a", "09:10", { label: "1 needs a look", tone: "attention" }) }, { ...row(2), day: day("a", "08:05") }, { ...row(3), day: day("b", "07:00"), from: true }],
    head: reading ? { refresh: { source: `${WHEEL}?days=90`, reading: true } } : {},
    links: [{ key: "more", label: "Look 90 days back", open: `${WHEEL}?days=90`, in_place: true }, { key: "back", label: "Back to all turns", open: "/v1/pages/turns" }],
    ...(days === "90" ? {} : { file: { source: "/v1/pages/csv/wheel", name: "wheel", filters: { days: "days" }, ask: { title: "Download the list", holds: "Time, Who", where: "To this device.", button: "Download", note: { title: "About one person.", line: "Delete it after." } } } }),
    paged: { source: WHEEL, filters: [{ key: "days", label: "How far back", picked: days, as: "chips", choices: ["7", "90"].map((d) => ({ value: d, label: `${d} days` })) }], page: 1, total: days === "90" ? 0 : 3, from: 1, to: 3 } } };
}
function api(extra: Record<string, Answer> = {}): Call[] {
  return mockApi({ "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [`${PAGES}/turns`]: { contract: "v1", kind: "list", title: "Turns", rows: [row(3)], paged: { source: "/v1/pages/turns", filters: [], total: 1, from: 1, to: 1 } },
    [`${PAGES}/turns/t3`]: CARD, [`${PAGES}/turns/t3/wheel`]: (url: string) => wheel(url), ...extra });
}
const AT = "/p/mill/turns?under=t3%2Fwheel";
const asked = (calls: Call[]) => calls.filter((c) => c.url.startsWith(`${PAGES}/turns/t3/wheel`)).map((c) => c.url.split("?")[1] || "");

describe("a list under a row", () => {
  it("opens from the row's card as a page over the tab, and the card closes", async () => {
    api(); openAt("/p/mill/turns");
    await userEvent.click(await screen.findByRole("button", { name: /turned wheel 3/ }));
    const card = within(await screen.findByRole("dialog"));
    expect(await card.findByText("Only an admin can open this.")).toBeInTheDocument();
    await userEvent.click(card.getByRole("button", { name: "Open: Everything that happened to this wheel" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Everything that happened to this wheel" })).toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe(`/app${AT}`);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("link", { name: "Back to all turns" })).toHaveAttribute("href", "/app/p/mill/turns");
  });

  it("has one heading a day, the row's time, and marks the row one came from", async () => {
    api(); openAt(AT);
    const heads = await screen.findAllByTestId("day-head");
    expect(heads.map((h) => h.textContent)).toEqual(["Day a2 turns1 needs a look", "Day b2 turns"]);
    expect(screen.getByText("08:05")).toBeInTheDocument();
    expect(screen.queryByText("today")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /^Show it in the list/ }));
    await waitFor(() => expect(document.activeElement).toHaveAttribute("data-from"));
    expect(document.activeElement).toHaveTextContent("turned wheel 3");
  });

  it("Stop is asked once: the answer takes the page's place and the address does not keep it", async () => {
    const calls = api(); openAt(AT);
    await userEvent.click(await screen.findByRole("button", { name: "Look 90 days back" }));
    await userEvent.click(await screen.findByRole("button", { name: /^Stop/ }));
    expect(await screen.findByText("This read was stopped.")).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).get("p.days")).toBe("90");
    expect(window.location.search).not.toContain("stop");
    expect(asked(calls)).toEqual(["", "days=90", "days=90&stop=1"]);
    expect(screen.queryByText(/fills in by itself/)).toBeNull();
  });

  it("says the tool's own words before a file, and downloads only after a yes", async () => {
    const calls = api({ "/api/v1/plugins/mill/list-file/csv/wheel": { text: "Time,Who\n", rows: 3, after: null, total: 3 } });
    // The browser's own part of a download is not here, and must not lead the page away.
    const press = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => undefined });
    openAt(AT);
    await userEvent.click(await screen.findByRole("button", { name: /Download as CSV/ }));
    const card = within(await screen.findByRole("dialog", { name: "Download the list" }));
    expect(card.getByText("About one person.")).toBeInTheDocument();
    expect(card.getByText("3 turns, as the list shows them.")).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes("list-file"))).toBe(false);
    await userEvent.click(card.getByRole("button", { name: "Download" }));
    await waitFor(() => expect(calls.some((c) => c.url.includes("list-file"))).toBe(true));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(press).toHaveBeenCalledTimes(1);
    press.mockRestore();
  });

  it("one that is refused gives the tool's reason and the way back", async () => {
    api({ [`${PAGES}/turns/t3/wheel`]: () => ({ status: 403, body: { error: "Mill: AWS said no to this page." } }) }); openAt(AT);
    expect(await screen.findByText(/AWS said no to this page/)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Back to Turns" })[0]).toHaveAttribute("href", "/app/p/mill/turns");
  });

  it("an older tool without the page says that it is not there", async () => {
    api({ [`${PAGES}/turns/t3/wheel`]: () => ({ status: 404, body: { error: "Mill: no such page" } }) }); openAt(AT);
    expect(await screen.findByText("Not here any more")).toBeInTheDocument();
  });
});

describe("where a list is shown", () => {
  const tabs = [{ key: "start", label: "S", kind: "summary" as const, source: "/v1/pages/start" }, { key: "turns", label: "T", kind: "list" as const, source: "/v1/pages/turns" }];
  it("on its tab, under a list's address, or nowhere", () => {
    expect(placeOf(tabs, "/v1/pages/turns?a=1")).toEqual({ tab: "turns", search: "p.a=1" });
    expect(placeOf(tabs, "/v1/pages/turns/k%3A1/wheel")).toEqual({ tab: "turns", search: "under=k%253A1%2Fwheel" });
    expect(placeOf(tabs, "/v1/pages/start/others")).toBeNull();
    expect(placeOf(tabs, "/v1/pages/turnstile")).toBeNull();
  });
  it("words asked once do not stay", () => {
    const paged = { source: "/x", filters: [{ key: "days", label: "", choices: [] }] };
    expect(lasting("/x?days=90&again=1", "/x", [paged])).toEqual({ address: "/x?days=90", once: true });
    expect(lasting("/x?days=7&page=2&until=z", "/x", [paged])).toEqual({ address: "/x?days=7&page=2&until=z", once: false });
  });
});
