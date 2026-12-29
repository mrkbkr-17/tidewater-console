import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChecksCard } from "@/components/blocks/dashboard";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { Timeline24 } from "@/components/blocks/timeline";
import { forgetPlaces } from "@/lib/places";

// Twenty made-up tools at once: long cards fold, Ctrl K stays short.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); forgetPlaces(); });

const checks = (bad: number, ok: number) => [...Array.from({ length: ok }, (_, i) => ({ label: "Fine " + i, tone: "ok" as const, line: "Fine." })),
  ...Array.from({ length: bad }, (_, i) => ({ label: "Bad " + i, tone: "broken" as const, line: "Broken." }))];
const inSight = (list: HTMLElement) => within(list).getAllByRole("listitem").filter((li) => !li.classList.contains("folded"));

describe("a long card is folded", () => {
  it("twelve checks stay, a button shows the rest and folds them again", async () => {
    render(<ChecksCard checks={checks(1, 30)} />);
    const list = screen.getByRole("list", { name: "Health checks" });
    expect(inSight(list)).toHaveLength(12);
    expect(inSight(list)[0]).toHaveTextContent("Bad 0");
    const button = screen.getByRole("button", { name: "Show all 31 checks" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(button);
    expect(inSight(list)).toHaveLength(31);
    await userEvent.click(screen.getByRole("button", { name: "Show the first 12 checks" }));
    expect(inSight(list)).toHaveLength(12);
  });

  it("never a check that needs a look, and a short card has no button", () => {
    const { unmount } = render(<ChecksCard checks={checks(15, 5)} />);
    expect(inSight(screen.getByRole("list", { name: "Health checks" }))).toHaveLength(15);
    unmount();
    render(<ChecksCard checks={checks(2, 10)} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("the day's lanes too, the tool and the lane named apart", async () => {
    render(<Timeline24 lanes={Array.from({ length: 14 }, (_, i) => ({ key: "k", label: "Crane", tool: "Yard " + i, spans: [] }))} />);
    expect(screen.getByTitle("Yard 13 · Crane").closest(".folded")).not.toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Show all 14 lanes" }));
    expect(screen.getByTitle("Yard 13 · Crane").closest(".folded")).toBeNull();
  });
});

const ids = Array.from({ length: 20 }, (_, i) => "yard-" + String(i + 1).padStart(2, "0"));
const PLUGINS = { plugins: ids.map((id) => ({ id, name: id, version: "1", answering: true, section: { label: id }, request_types: [],
  tabs: ["boats", "berths", "cranes", "gates"].map((key) => ({ key, label: key, kind: "list", find: true, source: "/v1/pages/" + key })) })), registered: [], waiting: 0 };
const ROWS = { contract: "v1", kind: "list", title: "Boats", rows: Array.from({ length: 30 }, (_, i) => ({ key: "r" + i, title: "quay " + i, status: "In", tone: "ok" })) };

describe("Ctrl K with eighty lists", () => {
  it("five rows in all, and how many there are", async () => {
    mockApi({ "/api/v1/plugins": PLUGINS, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
      ...Object.fromEntries(ids.map((id) => ["/api/v1/plugins/" + id + "/pages/", ROWS])),
      "/api/v1/plugins/yard-20/pages/gates": { ...ROWS, rows: ROWS.rows.map((r) => ({ ...r, line: "lantern" })) } });
    openAt("/settings/appearance");
    await screen.findAllByRole("link", { name: "yard-20" });
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const box = await screen.findByRole("combobox", { name: /^Search tasks/ });
    expect(box).toHaveAttribute("placeholder", "Search tasks, settings, pages and names");
    await userEvent.type(box, "quay");
    expect(await screen.findByRole("group", { name: "boats, berths, cranes and more, 5 of 2400" })).toBeInTheDocument();
    await userEvent.clear(box);
    await userEvent.type(box, "lantern");
    expect(await screen.findByRole("group", { name: "gates, 5 of 30" })).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(5);
  });

  it("lists that could not be read: three are named, the rest counted", async () => {
    mockApi({ "/api/v1/plugins": PLUGINS, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
      ...Object.fromEntries(ids.map((id) => ["/api/v1/plugins/" + id + "/pages/", () => ({ status: 502, body: { error: "It did not answer." } })])) });
    openAt("/settings/appearance");
    await screen.findAllByRole("link", { name: "yard-20" });
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(await screen.findByText(/^boats \(yard-01\), berths \(yard-01\), cranes \(yard-01\) and 77 more could not be read; their rows/)).toBeInTheDocument();
  });
});
