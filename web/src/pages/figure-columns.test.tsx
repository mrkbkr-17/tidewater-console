import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OwnPills } from "@/components/blocks/header-pills";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";

// Three small things a tool can send (contract section 4): rows of figures as columns, a row of the board under the list, and a check
// that is neither well nor a warning. A made-up tool, Mill.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const AT = "/api/v1/plugins/mill/pages/";
const TOOL = { id: "mill", name: "Mill", version: "1.0.0", answering: true, section: { label: "Mill" }, request_types: [], agents: [], now_checks: [],
  tabs: [{ key: "wheels", label: "Wheels", kind: "list", source: "/v1/pages/wheels" }] };
const COLUMNS = [{ key: "part", label: "Part", mono: true }, { key: "here", label: "In the plan" }, { key: "there", label: "In the mill" }];
const PARTS = { kind: "figures", title: "What is different", look: "columns", columns: COLUMNS, line: "The other 3 parts match.", rows: [
  { label: "axle", line: "In the plan: oak. In the mill: Not there.", tone: "attention", cells: { part: "axle", here: "oak", there: "Not there" } },
  { label: "cog", line: "In the plan: 12.", tone: "broken", cells: { part: "cog", here: 12, there: { odd: 1 } } }] };
const OTHERS = { kind: "figures", title: "Changed by hand", rows: [{ label: "door", line: "Painted." }] };
const list = (board: unknown[]) => ({ contract: "v1", kind: "list", title: "Wheels", rows: [{ key: "a", title: "big wheel", open: "/v1/pages/wheels/a" }], board });

function open(board: unknown[], card: unknown = { contract: "v1", kind: "detail", title: "big wheel", board: [{ panels: [PARTS] }] }) {
  mockApi({ "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] }, [AT + "wheels"]: list(board), [AT + "wheels/a"]: card });
  return openAt("/p/mill/wheels");
}
const before = (a: HTMLElement, b: HTMLElement) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("figures as columns", () => {
  it("are a table in a row's card, with the line at its foot and a dash for what was not sent", async () => {
    open([]);
    await userEvent.click(await screen.findByText("big wheel"));
    const table = await screen.findByRole("table", { name: "What is different" }), rows = within(table).getAllByRole("row");
    expect(within(rows[0]).getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["Part", "In the plan", "In the mill"]);
    expect(within(rows[1]).getAllByRole("cell").map((c) => c.textContent)).toEqual(["axle", "oak", "Not there"]);
    expect(within(rows[2]).getAllByRole("cell").map((c) => c.textContent)).toEqual(["cog", "12", "—"]);
    expect(within(table).getAllByTestId("row-dot")).toHaveLength(2);
    expect(screen.queryByText(/In the plan: oak/)).toBeNull();
    expect(screen.getByText("The other 3 parts match.")).toBeInTheDocument();
  });

  it("stay rows without the names of the columns", async () => {
    open([{ panels: [{ ...PARTS, columns: undefined }] }]);
    expect(await screen.findByText("In the plan: oak. In the mill: Not there.")).toBeInTheDocument();
    expect(screen.queryByTestId("figure-columns")).toBeNull();
  });
});

describe("a row of the board under the list", () => {
  it("stands below it with `under`, and above it without", async () => {
    const page = open([{ panels: [{ ...OTHERS, title: "Over" }] }, { under: true, panels: [OTHERS] }]);
    const row = await screen.findByText("big wheel");
    expect(before(screen.getByText("Over"), row)).toBe(true);
    expect(before(row, screen.getByText("Changed by hand"))).toBe(true);
    page.unmount();
    open([{ under: "yes", panels: [OTHERS] }]);
    expect(before(await screen.findByText("Changed by hand"), await screen.findByText("big wheel"))).toBe(true);
  });

  it("also for a list in a card", async () => {
    open([], { ...list([{ under: true, panels: [OTHERS] }]), title: "Its parts", rows: [{ key: "p", title: "small part" }] });
    await userEvent.click(await screen.findByText("big wheel"));
    expect(before(await screen.findByText("small part"), await screen.findByText("Changed by hand"))).toBe(true);
  });
});

it("a check that was not made is grey; without a tone it is green as before", () => {
  const pill = (check: object) => { const p = render(<MemoryRouter><OwnPills head={{ check: { text: "Columns not checked", ...check } }} /></MemoryRouter>); const tone = screen.getByTestId("check-pill").getAttribute("data-tone"); p.unmount(); return tone; };
  expect([pill({ tone: "idle" }), pill({}), pill({ tone: "ok" }), pill({ tone: "attention" }), pill({ tone: "broken" })]).toEqual(["idle", "ok", "ok", "warn", "warn"]);
});
