import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { DetailView } from "@/components/blocks/plugin-kit";
import { cleanPage } from "@/lib/page-shape";
import type { PageDoc } from "@/lib/plugins";

// The Who has access card (contract section 4), with made-up people.
const plan = (action: string) => ({ key: action, label: action, plan: { action } });
const LEVELS = [["read", "Read"], ["write", "Write"], ["read-write", "Read/write"], ["admin", "Admin"]];
const person = (name: string, level: string | null = "read", more: object = {}) => ({ key: name, name, about: "Person · whole bucket", level,
  details: ["arn:aws:iam::111122223333:user/" + name], levels: LEVELS.map(([value, label]) => ({ value, label, action: plan(`${name} to ${value}`) })),
  remove: plan("remove " + name), ...more });
const CLOSED = { state: "closed", line: "Not public." };
const raw = (access: object) => ({ contract: "v1", kind: "detail", title: "Access", status: "Closed to the public", tone: "ok", details: "s3://north/",
  facts: [{ label: "Has access", value: "the old card" }], actions: [plan("Old button")],
  access: { title: "Who has access", sub: "north", add: { ...plan("add"), label: "Add access" }, public: CLOSED, rows: [], ...access } });
function view(access: object) {
  const run = vi.fn();
  render(<MemoryRouter><DetailView doc={cleanPage(raw(access)) as PageDoc} run={run} plugin="canals" source="/v1/pages/a" lead /></MemoryRouter>);
  return { run, u: userEvent.setup() };
}
const old = () => screen.queryByText("the old card");

describe("Who has access", () => {
  it("stands in place of the old facts, status, buttons and address", () => {
    view({ rows: [person("Ana")] });
    expect(old()).toBeNull();
    for (const gone of ["Closed to the public", "s3://north/", "Old button"]) expect(screen.queryByText(gone)).toBeNull();
    expect(screen.getByRole("heading", { name: "Who has access" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Add access" })).toBeVisible();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("another level opens its plan and the list still says the level they have; the same level does nothing", async () => {
    const { run, u } = view({ rows: [person("Ana")] });
    const list = () => screen.getByRole("button", { name: "Level for Ana: Read" });
    list().focus();
    await u.keyboard("{Enter}");
    expect(await screen.findByRole("menuitemradio", { name: "Read" })).toHaveAttribute("aria-checked", "true");
    await u.click(screen.getByRole("menuitemradio", { name: "Read" }));
    expect(run).not.toHaveBeenCalled();
    await u.click(list());
    await u.click(await screen.findByRole("menuitemradio", { name: "Read/write" }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0].plan).toEqual({ action: "Ana to read-write" });
    expect(run.mock.calls[0][1]).toEqual({ source: "/v1/pages/a" });
    expect(list()).toBeVisible();
    await u.click(screen.getByRole("button", { name: "Remove Ana" }));
    expect(run.mock.calls[1][0].plan).toEqual({ action: "remove Ana" });
  });

  it("Remove is red only when its action says `warn`", () => {
    view({ rows: [person("Ana", "read", { remove: { ...plan("remove Ana"), warn: true } }), person("Ben")] });
    const red = (name: string) => screen.getByRole("button", { name }).className.split(" ").includes("text-crit");
    expect(red("Remove Ana")).toBe(true);
    expect(red("Remove Ben")).toBe(false);
  });

  it("a page that sends `who` as well shows this card only", () => {
    render(<MemoryRouter><DetailView doc={cleanPage({ ...raw({ rows: [person("Ana")] }), who: { version: 1, title: "Who can open it", rows: [{ key: "z", name: "Zed" }] } }) as PageDoc} run={vi.fn()} plugin="canals" lead /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Remove Ana" })).toBeVisible();
    expect(screen.queryByText("Who can open it")).toBeNull();
    expect(old()).toBeNull();
  });

  it("draws nothing of `who` beside it: no Check again, and its own check holds no button here", () => {
    const open = "/v1/pages/north/who?again=1";
    const who = { version: 1, title: "Who can open it", rows: [{ key: "z", name: "Zed" }], check_again: { label: "Check again", open }, progress: { title: "Reading who can open it" } };
    const links = [{ key: "again", label: "Check again", open }, { key: "other", label: "Files", open: "/v1/pages/north/files" }];
    const at = (more: object) => <MemoryRouter><DetailView doc={cleanPage({ ...raw({ rows: [person("Ana")] }), links, busy: "checking", ...more }) as PageDoc} run={vi.fn()} plugin="canals" lead /></MemoryRouter>;
    const { rerender } = render(at({ who }));
    expect(screen.getAllByTestId("access-card")).toHaveLength(1);
    for (const gone of ["who", "Zed"]) expect(screen.queryByTestId(gone) ?? screen.queryByText(gone)).toBeNull();
    expect(screen.queryByText("Check again")).toBeNull();
    expect(screen.getByText("Files")).toBeVisible();
    expect(screen.queryByText(/checking/i)).toBeNull();
    expect(screen.getByRole("button", { name: "Remove Ana" })).toBeEnabled();
    rerender(at({ who: { ...who, progress: undefined } }));   // busy with something else: the buttons wait
    expect(screen.getByRole("button", { name: "Remove Ana" })).toBeDisabled();
  });

  it("opens AWS's full name under Details", async () => {
    const { u } = view({ rows: [person("Ana")] });
    expect(screen.queryByText(/^arn:/)).toBeNull();
    await u.click(screen.getByRole("button", { name: "Details for Ana" }));
    expect(screen.getByText("arn:aws:iam::111122223333:user/Ana")).toBeVisible();
  });

  it("names two rows of one person apart, and keeps both when they share a key", () => {
    view({ rows: [person("Ana"), person("Ana", "write", { about: "Person · folder reports/" })] });
    expect(screen.getByRole("button", { name: "Remove Ana, Person · whole bucket, Read" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Level for Ana, Person · folder reports/: Write" })).toBeVisible();
  });

  it("names both Remove buttons apart after Keep both: same person, same place, two levels", () => {
    view({ rows: [person("Ana"), person("Ana", "write"), person("Ben")] });
    for (const name of ["Remove Ana, Person · whole bucket, Read", "Remove Ana, Person · whole bucket, Write", "Remove Ben",
      "Details for Ana, Person · whole bucket, Read", "Details for Ana, Person · whole bucket, Write"])
      expect(screen.getAllByRole("button", { name })).toHaveLength(1);
  });

  it("shows levels as words to a person who may not change them", () => {
    const bare = { levels: undefined, remove: null };
    view({ add: null, rows: [person("Ana", "read-write", bare), person("Ben", null, { remove: null, note: "Set outside this console." })] });
    expect(screen.getByText("Read/write")).toBeVisible();
    expect(screen.getByText("Other level")).toBeVisible();
    expect(screen.getByText("Set outside this console.")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^(Level|Remove|Add)/ })).toBeNull();
  });

  it("has the search field past ten rows only, and finds by name", async () => {
    const { u } = view({ rows: Array.from({ length: 11 }, (_, i) => person("Person " + (i === 10 ? "Kestrel" : i))) });
    await u.type(screen.getByRole("searchbox"), "kestrel");
    expect(within(screen.getByRole("list", { name: "Who has access" })).getAllByRole("listitem")).toHaveLength(1);
    await u.type(screen.getByRole("searchbox"), "x");
    expect(screen.getByText(/^No people, groups or roles match/)).toBeVisible();
  });

  it("says nobody only when that is known", () => {
    view({});
    expect(screen.getByText("No one has been given access here yet.")).toBeVisible();
  });
  it("does not say nobody when a row could not be drawn", () => {
    view({ rows: [{ about: "no name" }] });
    expect(screen.queryByText(/^No one/)).toBeNull();
    expect(screen.getByText(/can’t be shown/)).toBeVisible();
  });

  it.each([["open", "open"], ["unknown", "unknown"], ["something newer", "unknown"]])("public access %s is the first thing on the card", (state, drawn) => {
    view({ public: { state, line: "Anyone can read this bucket." } });
    const box = screen.getByTestId("access-public");
    expect(box).toHaveAttribute("data-state", drawn);
    expect(screen.getByTestId("access-card").firstElementChild).toBe(box);
  });

  it.each([["no rows", { rows: undefined }], ["no line on public access", { public: { state: "closed" } }]])("with %s the old card is drawn", (_, access) => {
    view(access);
    expect(old()).toBeVisible();
    expect(screen.getByRole("button", { name: "Old button" })).toBeVisible();
  });
});
