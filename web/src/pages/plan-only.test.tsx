import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";

// Three mends asked for by the Redshift tool, with a made-up tool, Mill: a plan with
// `apply: null` is only shown, a change that has started says so, and a form's card has the form's own title.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const TOOL = { id: "mill", name: "Mill", version: "1.0.0", answering: true, section: { label: "Mill" },
  tabs: [{ key: "wheels", label: "Wheels", kind: "list", source: "/v1/pages/wheels" }], request_types: [], agents: [], now_checks: [] };
const PAGE = "/api/v1/plugins/mill/pages/wheels", PLAN = "POST /api/v1/plugins/mill/plan", APPLY = "POST /api/v1/plugins/mill/apply";
const LIST = { contract: "v1", kind: "list", title: "Wheels", rows_as: "page", rows: [{ key: "north", title: "north", status: "Running", tone: "ok",
  open: "/v1/pages/wheels/north", actions: [{ key: "stop", label: "Stop", plan: { action: "stop" }, ask: { yes: "Stop it" } }] }] };
const NORTH = { contract: "v1", kind: "detail", title: "north", status: "Running", tone: "ok",
  facts: [{ group: "Costs", label: "Limit", value: "$50", action: { key: "limit", label: "Change", form: "/v1/forms/limit" } }] };
const FORM = { contract: "v1", kind: "form", title: "Spending limit of north", fields: [{ key: "limit", label: "Most to spend", kind: "text", default: "50" }],
  submit: { label: "See the plan", plan: { action: "limit" } } };
const PLANNED = { status: "planned", plan: { seal: "s1" }, summary: "Set the limit to $50", confirm_label: "Set the limit", apply: "/v1/apply" };
const WORDS = "Making the change. It takes a few minutes.";
const STARTED: [string, object][] = [["started", { status: "started", message: WORDS }],
  ["held, in its result too", { status: "held", message: WORDS, result: { status: "held", message: WORDS, calls: [] } }]];

function world(extra: Record<string, Answer> = {}) {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [PAGE]: LIST, [`${PAGE}/north`]: NORTH, "/api/v1/plugins/mill/forms/limit": FORM, [PLAN]: PLANNED, [APPLY]: { status: "done", result: {} }, ...extra });
}
const sheet = () => within(screen.getByTestId("sheet"));
async function change() {
  openAt("/p/mill/wheels?open=north");
  await userEvent.click(await screen.findByRole("button", { name: "Change" }));
  await userEvent.click(await screen.findByRole("button", { name: "See the plan" }));
  await screen.findByLabelText("The plan");
}
async function stop() {
  openAt("/p/mill/wheels?open=north");
  await userEvent.click(await screen.findByRole("button", { name: "Stop" }));
  await userEvent.click(await screen.findByRole("button", { name: "Stop it" }));
}
const applies = (calls: { url: string }[]) => calls.filter((c) => c.url.endsWith("/apply"));

describe("a plan that cannot be done", () => {
  it("is shown with the tool's words and only Close, with no name to type", async () => {
    world({ [PLAN]: { ...PLANNED, apply: null, confirm_name: "north", notes: ["Tidewater may not do this yet."] } });
    await change();
    expect(sheet().getByText("Tidewater may not do this yet.")).toBeInTheDocument();
    expect(sheet().getByText("This only shows what would change.")).toBeInTheDocument();
    expect(sheet().queryByText(/until you confirm/)).toBeNull();
    expect(sheet().queryByRole("button", { name: "Set the limit" })).toBeNull();
    expect(sheet().queryByRole("button", { name: "Cancel" })).toBeNull();
    expect(sheet().queryByLabelText(/to confirm/)).toBeNull();
    await userEvent.click(sheet().getAllByRole("button", { name: "Close" }).at(-1)!);
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
  });

  it("asked for in the row itself, opens the card and sends nothing", async () => {
    const calls = world({ [PLAN]: { ...PLANNED, apply: null } });
    await stop();
    expect(await screen.findByText("This only shows what would change.")).toBeInTheDocument();
    expect(applies(calls)).toHaveLength(0);
  });

  it.each([["an address", "/v1/apply"], ["nothing said", undefined]])("keeps its button with %s", async (_n, apply) => {
    world({ [PLAN]: { ...PLANNED, apply } });
    await change();
    expect(sheet().getByRole("button", { name: "Set the limit" })).toBeEnabled();
  });
});

describe("a change that has started", () => {
  it.each(STARTED)("says Started, not Held: %s", async (_n, answer) => {
    world({ [APPLY]: answer });
    await change();
    await userEvent.click(sheet().getByRole("button", { name: "Set the limit" }));
    expect((await sheet().findByText("Started")).className).toContain("text-info");
    expect(sheet().queryByText("Held")).toBeNull();
    expect(sheet().getByText(WORDS)).toBeInTheDocument();
    expect(screen.getByTestId("toast")).toHaveAttribute("data-tone", "info");
  });

  it.each(STARTED)("from the row itself, is a plain message and no trouble: %s", async (_n, answer) => {
    world({ [APPLY]: answer });
    await stop();
    expect(await screen.findByTestId("toast")).toHaveTextContent(`north: ${WORDS}`);
    expect(screen.getByTestId("toast")).toHaveAttribute("data-tone", "info");
    expect(screen.queryByTestId("row-trouble")).toBeNull();
  });

  it("one that waits for another step still says Held, in amber", async () => {
    world({ [APPLY]: { status: "held", message: "Waits for another step." } });
    await change();
    await userEvent.click(sheet().getByRole("button", { name: "Set the limit" }));
    expect((await sheet().findByText("Held")).className).toContain("text-warn");
    expect(sheet().queryByText("Started")).toBeNull();
  });
});

describe("the form behind a button", () => {
  it("has its own title, and so has its plan", async () => {
    world();
    openAt("/p/mill/wheels?open=north");
    await userEvent.click(await screen.findByRole("button", { name: "Change" }));
    expect(await sheet().findByRole("heading", { name: "Spending limit of north" })).toBeInTheDocument();
    expect(sheet().queryByRole("heading", { name: "Change" })).toBeNull();
    await userEvent.click(sheet().getByRole("button", { name: "See the plan" }));
    await screen.findByLabelText("The plan");
    expect(sheet().getByRole("heading", { name: "Spending limit of north" })).toBeInTheDocument();
  });
});
