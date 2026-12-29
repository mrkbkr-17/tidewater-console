import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { costsHome } from "@/lib/costs-home";
import { COSTS_TOOL, costsAnswer, type State } from "@/test/costs-answer";

// Home's card for Costs: the numbers of the Costs pages, against the same made-up tool.

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T15:00:00Z") }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

const API = "/api/v1/plugins/ledger/pages";
const refused: Answer = () => ({ status: 403, body: { message: "Costs is not for your role." } });
function home(state: State = "overview", extra: Record<string, Answer> = {}) {
  mockApi({
    "/api/v1/plugins": { plugins: [COSTS_TOOL], registered: [{ id: "ledger", state: "ok" }], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [`${API}/overview`]: costsAnswer("overview", state), [`${API}/idle`]: costsAnswer("idle", state), ...extra });
  openAt("/");
}
const card = async () => within(await screen.findByLabelText("Ledger"));
const box = async (text: string) => { await waitFor(() => expect(screen.getByLabelText("Ledger")).toHaveTextContent(text)); return screen.getByLabelText("Ledger"); };

describe("Home's card for Costs", () => {
  it("shows this month so far and the number of things Costs lists as not in use, and Home says so too", async () => {
    home();
    const it_ = await box("Things that need a look6");
    expect(it_).toHaveTextContent("$474.10This month so far · Dec 1 to 22");
    expect((costsAnswer("idle") as { data: { rows: unknown[] } }).data.rows).toHaveLength(6);
    expect((await card()).getByText("Needs a look")).toBeInTheDocument();
    expect(it_).not.toHaveTextContent("no numbers to show");
    expect(screen.queryByText("Nothing needs you right now.")).toBeNull();
  });

  it("nothing to look at is healthy", async () => {
    home("calm");
    const it_ = await box("Things that need a look0");
    expect(it_).toHaveTextContent("Nothing found that you pay for and don’t use.");
    expect((await card()).getByText("Healthy")).toBeInTheDocument();
  });

  it("never read: says so and what to press; an older tool that lets nobody read them now says where to look", async () => {
    home("never");
    expect(await box("The costs have not been read yet.")).toHaveTextContent("Open Ledger and press “Read the costs”.");
    expect(screen.getByLabelText("Ledger")).not.toHaveTextContent("$");
    const line = (doc: ReturnType<typeof costsHome>) => doc?.hero?.line;
    expect(line(costsHome({ ...costsAnswer("overview", "never"), may_change: false, may_press: undefined }, undefined))).toBe("The costs have not been read yet. Open Ledger to see why.");
  });

  it("AWS refused, with nothing kept: the tool's own line, no amount", async () => {
    home("refused");
    const words = (costsAnswer("overview", "refused") as { words: string }).words;
    expect(await box(words)).not.toHaveTextContent("$");
    expect((await card()).getByText("Needs a look")).toBeInTheDocument();
  });

  it("a reading that failed later: the tool's own line, the older amount and the day it counts to", async () => {
    const words = "AWS refuses these costs: the permission ce:GetCostAndUsage is missing.";
    home("overview", { [`${API}/overview`]: { ...costsAnswer("overview"), state: "refused", words } });
    expect(await box(`${words} The amount is an older one, counted up to Dec 22.`)).toHaveTextContent("$474.10");
  });

  it.each(["overview", "idle"])("who may not open Costs sees no amount and no count, when %s says no", async (page) => {
    home("overview", { [`${API}/${page}`]: refused });
    expect(await box("Its numbers could not be read just now.")).not.toHaveTextContent(/\$|look\d/);
  });

  it("the list of things could not be read: the amount stays, the number is not guessed", async () => {
    home("overview", { [`${API}/idle`]: () => ({ status: 500, body: { message: "It broke." } }) });
    expect(await box("Could not be read just now.")).toHaveTextContent("$474.10");
    expect(screen.getByLabelText("Ledger")).toHaveTextContent("Things that need a look—");
  });
});

describe("costsHome", () => {
  const over = costsAnswer("overview"), idle = costsAnswer("idle") as { data: { rows: unknown[] } };
  it("last month's numbers are never called this month's", () => {
    const hero = costsHome(over, idle, { now: new Date("2027-01-01T08:00:00Z") })!.hero!;
    expect([hero.label, hero.window, hero.line]).toEqual(["Costs in December", "Dec 1 to 22", "There are no numbers for this month yet."]);
  });
  it("one thing, nobody looked yet, and an overview that is kept but could not be read again", () => {
    expect(costsHome(over, { ...idle, data: { ...idle.data, rows: idle.data.rows.slice(0, 1) } })!.hero!.tiles![0]).toMatchObject({ label: "Thing that needs a look", value: 1 });
    expect(costsHome(over, { ...idle, data: { rows: [], sources: [] } })!.hero!.tiles![0]).toMatchObject({ value: "—", context: "Nothing has been checked yet." });
    const not_shown = "Some are not shown to you.";
    for (const [sources, value] of [[[], "—"], [[{ key: "aws", state: "ok" }], 0]])
      expect(costsHome(over, { ...idle, data: { rows: [], sources, not_shown } })!.hero!.tiles![0]).toMatchObject({ value, context: not_shown });
    expect(costsHome(over, idle, { trouble: "It did not answer." })!.hero!.line).toBe("It did not answer. The amount is an older one, counted up to Dec 22.");
    expect(costsHome("odd", idle)).toBeUndefined();
  });
});
