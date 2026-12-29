import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DetailView } from "@/components/blocks/plugin-kit";
import { cleanPage } from "@/lib/page-shape";
import type { PageDoc } from "@/lib/plugins";

// Who can open it (contract section 4), with a made-up tool's card: who may open a lock gate.
type Obj = Record<string, unknown>;
const person = (n: number, more: Obj = {}): Obj => ({ key: `p${n}`, name: `Keeper ${String(n).padStart(2, "0")}`, kind: "person", kind_label: "(person)", status: "can",
  level: "Read", tone: "ok", partial: "", why: "own_permissions", in: ["can_open"], reason: "Own rights", lines: [{ head: "Read.", text: `Looks only, ${n}.` }],
  small: `gate/keeper-${n}`, remove: [], ...more });
const ROWS = [person(1, { name: "Odd job", kind: "role", status: "not_sure", level: "Not sure", tone: "attention", in: ["not_sure"], reason: "Might have access" }),
  person(2, { name: "Émile Roux", level: "Read/write", partial: "can't delete", why: "added_here", in: ["can_open", "admin"], reason: "Added here",
    remove: [{ action: "remove-2", label: "Remove what was added here" }, { action: "gone", label: "Not there" }] }),
  person(3, { name: "Night crew", kind: "group", why: "both", reason: "Both" }), ...Array.from({ length: 10 }, (_, n) => person(n + 4))];
const FULL: Obj = { version: 1, state: "full", title: "Who can open this gate", line: "Press a row to see why.", page_size: 10, rows: ROWS, checked: "Checked today at 2:14 PM.",
  counts: [{ key: "can_open", label: "Can open it", value: 12 }, { key: "admin", label: "Admin", value: 1 }, { key: "not_sure", label: "Not sure", value: 1 }],
  check_again: { label: "Check again", open: "/v1/pages/gates/who?again=1" }, others: "The other 5 can't open this gate.",
  find: { label: "Find someone", placeholder: "Type a name", nobody: "Nobody matches.", everyone: "Show everyone",
    kinds: [{ key: "all", label: "Everyone" }, { key: "person", label: "People" }, { key: "role", label: "Roles" }], reasons: [{ key: "added_here", label: "Added here" }] },
  how: { title: "How this was worked out", steps: ["It read the gate's rules."], cant_see_title: "What it can't see", cant_see: ["Other canals."], end: "It only reads." },
  folded: { title: "Water and weather", facts: [{ label: "Water", value: "Calm." }] } };
const PAGE: Obj = { contract: "v1", kind: "detail", title: "Access", history: [], details: "gate://north/",
  facts: [{ label: "Account", value: "north" }, { label: "Can open it", value: "12", group: "Who can open this gate" }, { label: "Keeper 04 (person)", value: "x", group: "Can open it", fold: true },
    { label: "How this was worked out", value: "It read" }, { label: "Water", value: "Calm.", group: "Water and weather" }, { label: "Has access", value: "A grant on no row", group: "Who can open this gate" }],
  actions: [{ key: "add", label: "Add access", form: "/v1/forms/add", primary: true }, { key: "remove-2", label: "Remove Émile Roux", plan: { type: "gate" } }],
  links: [{ key: "again", label: "Check again", open: "/v1/pages/gates/who?again=1" }] };
const view = (who: Obj = FULL, page: Obj = {}, run = vi.fn()) => {
  const client = new QueryClient();
  const at = (w: Obj, p: Obj) => <QueryClientProvider client={client}><DetailView doc={cleanPage({ ...PAGE, ...p, who: w }) as PageDoc} run={run} plugin="canals" source="/v1/pages/gates/who" lead /></QueryClientProvider>;
  const r = render(at(who, page));
  return { run, client, again: (w: Obj, p: Obj = {}) => r.rerender(at(w, p)) };
};
const names = () => within(screen.getByTestId("who")).queryAllByRole("listitem").map((li) => within(li).getAllByRole("button")[0].textContent);
const press = (name: RegExp | string) => userEvent.click(screen.getByRole("button", { name }));

afterEach(() => vi.unstubAllGlobals());

describe("Who can open it", () => {
  it("a count filters the list, and the first one shows every row again", async () => {
    view();
    expect(names()).toHaveLength(10);
    expect(screen.getByText("Showing 1 to 10 of 13: 1 not sure, 12 can open it")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "12 Can open it" })).toHaveAttribute("aria-pressed", "true");
    await press("1 Admin");
    expect(names()).toEqual([expect.stringContaining("Émile Roux")]);
    expect(screen.getByRole("button", { name: "12 Can open it" })).toHaveAttribute("aria-pressed", "false");
    await press("12 Can open it");
    expect(names()).toHaveLength(10);
  });

  it("pages, and a new filter starts at the first page", async () => {
    view();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    await press("Next");
    expect(screen.getByText(/^Showing 11 to 13 of 13/)).toBeInTheDocument();
    expect(names()).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    await press("People");
    expect(screen.getByText(/^Showing 1 to 10 of 11/)).toBeInTheDocument();
  });

  it("finds by name, accents typed or not; nobody found offers everyone", async () => {
    view();
    await userEvent.type(screen.getByLabelText("Find someone", { selector: "input" }), "emile");
    expect(names()).toEqual([expect.stringContaining("Émile Roux")]);
    await userEvent.type(screen.getByLabelText("Find someone", { selector: "input" }), "x");
    expect(screen.getByText(/Nobody matches\./)).toBeInTheDocument();
    await press("Show everyone");
    expect(names()).toHaveLength(10);
    // A reason holds the rows that have both, and is taken off by a second press.
    await press("Added here");
    expect(names()).toHaveLength(2);
    await press("Added here");
    expect(names()).toHaveLength(10);
  });

  it("its Remove is red when the action says `warn`", async () => {
    view(FULL, { actions: [{ key: "remove-2", label: "Remove Émile Roux", plan: { type: "gate" }, warn: true }] });
    await press(/^Émile Roux/);
    expect(screen.getByRole("button", { name: "Remove what was added here" })).toHaveClass("text-crit");
  });

  it("a row opens in place with its lines, and its Remove is the card's own action", async () => {
    const { run } = view();
    const row = screen.getByRole("button", { name: /^Émile Roux/ });
    expect(row).toHaveTextContent("Émile Roux (person)Read/writecan't deleteAdded here");
    expect(screen.queryByText("Read.")).toBeNull();
    row.focus();
    await userEvent.keyboard("{Enter}");
    expect(row).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Read.").tagName).toBe("B");
    expect(screen.getByText("gate/keeper-2")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Not there" })).toBeNull();
    expect(screen.getByRole("button", { name: "Remove what was added here" })).not.toHaveClass("text-crit");
    await press("Remove what was added here");
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ key: "remove-2" }), { source: "/v1/pages/gates/who" });
    // It is not at the card's foot a second time; the rest of the actions is.
    expect(screen.queryByRole("button", { name: "Remove Émile Roux" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add access" })).toBeInTheDocument();
  });

  it("says once what the facts say too, keeps what only they say, and folds the last parts", async () => {
    view();
    expect(screen.queryByText("Calm.")).toBeNull();
    expect(screen.getAllByText("How this was worked out")).toHaveLength(1);
    expect(screen.getByText("north")).toBeInTheDocument();
    expect(screen.getByText("A grant on no row")).toBeInTheDocument();
    await press("Water and weather");
    expect(screen.getByText("Calm.")).toBeVisible();
    await press("How this was worked out");
    expect(screen.getByText("Other canals.")).toBeVisible();
  });

  it("Check again reads the tool's address into this card, and no card opens on top", async () => {
    const fetched = vi.fn(async (url: string | URL | Request) => { void url; return new Response(JSON.stringify({ ...PAGE, title: "New", who: FULL }), { headers: { "Content-Type": "application/json" } }); });
    vi.stubGlobal("fetch", fetched);
    const { client } = view();
    await press("Check again");   // one button: the page's link to the same address is left out
    await waitFor(() => expect(client.getQueryData<PageDoc>(["plugins", "canals", "page", "/v1/pages/gates/who"])?.title).toBe("New"));
    expect(String(fetched.mock.calls[0][0])).toContain("again=1");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("while it checks: the progress, no counts and no Check again, Remove held; then the full list in the same card", async () => {
    const { counts, checked, find, how, others, ...rest } = FULL;
    void [counts, checked, find, how, others];
    const { again } = view({ ...rest, state: "checking", line: "Checking now.", rows: [ROWS[1]], progress: { title: "Reading each keeper", line: "You can close this card." } }, { busy: "Checking now", links: [] });
    expect(screen.getByText("Reading each keeper")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    await press(/^Émile Roux/);
    expect(screen.getByRole("button", { name: "Remove what was added here" })).toBeDisabled();
    again({ ...rest, progress: { title: "Reading", done: 140, of: 214 } });
    expect(screen.getByText("140 of 214")).toBeInTheDocument();
    again(FULL);
    expect(names()).toHaveLength(10);
  });

  it("a list that may miss people says so, with the way to check again", () => {
    const { counts, checked, find, how, others, ...rest } = FULL;
    void [counts, checked, find, how, others];
    view({ ...rest, state: "before", rows: [ROWS[1]], notice: { title: "This list may be missing people", lines: ["Only the gate's own rules are read."] } });
    expect(screen.getByText("Only the gate's own rules are read.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check again" })).toBeEnabled();
    expect(screen.queryByText("A grant on no row")).toBeNull();   // the rows are the grants
  });

  it("odd parts never stop the card: two rows with one key are both drawn, and a version it does not know leaves the facts", () => {
    const { again } = view({ ...FULL, page_size: 0, rows: [ROWS[1], ROWS[1], null, { key: "x" }, person(9, { tone: "purple", lines: "no", in: 4 })] });
    expect(names()).toHaveLength(3);
    again({ ...FULL, version: 2 });
    expect(screen.queryByTestId("who")).toBeNull();
    expect(screen.getByText("Keeper 04 (person)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove Émile Roux" })).toBeInTheDocument();
  });
});
