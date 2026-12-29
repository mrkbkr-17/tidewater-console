import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Table } from "./tiles";
import { sortKey } from "@/lib/table-sort";

// The console's table part sorts every named column: empty cells, mixed
// units, dates, long text, ties and the sort kept across a reload. Made-up rows only.

function At({ at }: { at: string }) {
  return <span>{at.slice(0, 10)}</span>;
}

const ROWS = [
  { key: "b", name: "Beta", rule: "Required", size: "2 MB", when: "2026-12-17T09:00:00Z", note: "Any value" },
  { key: "a", name: "alpha", rule: "Required", size: "512 KB", when: "2026-12-15T09:00:00Z", note: "dev, prod" },
  { key: "c", name: "Gamma", rule: "Suggested", size: "1 GB", when: "2026-12-16T09:00:00Z", note: "" },
];

function Rules({ sortId, fold }: { sortId?: string; fold?: boolean }) {
  return (
    <Table head={["Name", "Rule", "Size", "When", "Note", ""]} label="Made-up rules" sortId={sortId} fold={fold}>
      {ROWS.map((r) => (
        <tr key={r.key} role="row">
          <td role="cell">{r.name}</td>
          <td role="cell">{r.rule}</td>
          <td role="cell">{r.size}</td>
          <td role="cell"><At at={r.when} /></td>
          <td role="cell" data-sort={r.note === "" ? "" : undefined}>{r.note || <span>None</span>}</td>
          <td role="cell"><button type="button">Edit {r.name}</button></td>
        </tr>
      ))}
    </Table>
  );
}

const table = () => screen.getByRole("table", { name: "Made-up rules" });
const names = () => within(table()).getAllByRole("row").slice(1).map((r) => r.querySelector("td")!.textContent);
// happy-dom does not give <th> its columnheader role, so the header is found as the cell itself.
const header = (name: string) => [...table().querySelectorAll("th")].find((th) =>
  (th.querySelector(".sort-button")?.textContent ?? th.textContent)?.trim() === name)!;
const button = (name: string) => within(table()).getByRole("button", { name });

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

describe("Table sorting", () => {
  it("sorts a column up, down, and back to the page's order, and marks the header", async () => {
    render(<Rules />);
    expect(names()).toEqual(["Beta", "alpha", "Gamma"]);
    expect(header("Name")).not.toHaveAttribute("aria-sort");


    await userEvent.click(button("Name"));
    expect(names()).toEqual(["alpha", "Beta", "Gamma"]);
    expect(header("Name")).toHaveAttribute("aria-sort", "ascending");

    await userEvent.click(button("Name"));
    expect(names()).toEqual(["Gamma", "Beta", "alpha"]);
    expect(header("Name")).toHaveAttribute("aria-sort", "descending");

    await userEvent.click(button("Name"));
    expect(names()).toEqual(["Beta", "alpha", "Gamma"]);
    expect(header("Name")).not.toHaveAttribute("aria-sort");
  });

  it("compares mixed units and dates by what they mean, and keeps the action column out of sorting", async () => {
    render(<Rules />);
    await userEvent.click(button("Size"));
    expect(names()).toEqual(["alpha", "Beta", "Gamma"]);      // 512 KB, 2 MB, 1 GB
    await userEvent.click(button("Size"));
    expect(names()).toEqual(["Gamma", "Beta", "alpha"]);

    await userEvent.click(button("When"));
    expect(names()).toEqual(["alpha", "Gamma", "Beta"]);      // 15, 16, 17 Dec
    // The last, unnamed column has no sort button.
    expect([...table().querySelectorAll("th")].at(-1)).toHaveTextContent("");
    expect([...table().querySelectorAll("th")].at(-1)!.querySelector("button")).toBeNull();
  });

  it("puts empty cells last both ways, keeps ties in the page's order, and sorts long text", async () => {
    render(
      <Table head={["Rule", "Note", "Long"]} label="Ties">
        {[
          { k: "1", rule: "Required", note: "", long: "b".repeat(3000) },
          { k: "2", rule: "Suggested", note: "Any value", long: "a".repeat(3000) },
          { k: "3", rule: "Required", note: "dev, prod", long: "c".repeat(3000) },
        ].map((r) => (
          <tr key={r.k} role="row">
            <td role="cell">{r.rule}</td>
            <td role="cell" data-sort={r.note === "Any value" || r.note === "" ? "" : undefined}>{r.note || <span>None</span>}</td>
            <td role="cell">{r.long}</td>
          </tr>
        ))}
      </Table>
    );
    const t = screen.getByRole("table", { name: "Ties" });
    const cells = (col: number) => within(t).getAllByRole("row").slice(1).map((r) => r.querySelectorAll("td")[col].textContent);
    const head = (name: string) => within(t).getByRole("button", { name });

    await userEvent.click(head("Rule"));
    expect(cells(0)).toEqual(["Required", "Required", "Suggested"]);
    await userEvent.click(head("Rule"));
    // Ties ("Required" twice) keep the order the page sent them in.
    expect(cells(0)).toEqual(["Suggested", "Required", "Required"]);
    expect(within(t).getAllByRole("row").slice(1).map((r) => r.querySelectorAll("td")[2].textContent)[1]).toBe("b".repeat(3000));

    // Both notes stand for nothing: they go last in both directions, in the page's order.
    await userEvent.click(head("Note"));
    expect(cells(1)).toEqual(["dev, prod", "None", "Any value"]);
    expect(cells(2)).toEqual(["c".repeat(3000), "b".repeat(3000), "a".repeat(3000)]);
    await userEvent.click(head("Note"));
    expect(cells(1)).toEqual(["dev, prod", "None", "Any value"]);
    expect(cells(2)).toEqual(["c".repeat(3000), "b".repeat(3000), "a".repeat(3000)]);

    await userEvent.click(head("Note"));   // back to the page's order
    expect(cells(2)).toEqual(["b".repeat(3000), "a".repeat(3000), "c".repeat(3000)]);
    await userEvent.click(head("Long"));
    expect(cells(2)).toEqual(["a".repeat(3000), "b".repeat(3000), "c".repeat(3000)]);
  });

  it("keeps the sort on refresh through a table's sortId, and ignores a stored sort that no longer fits", async () => {
    const first = render(<Rules sortId="rules" />);
    await userEvent.click(button("Name"));
    expect(localStorage.getItem(sortKey("rules"))).toContain("Name");
    first.unmount();

    const second = render(<Rules sortId="rules" />);
    expect(names()).toEqual(["alpha", "Beta", "Gamma"]);
    expect(header("Name")).toHaveAttribute("aria-sort", "ascending");
    // Pressing again works from the remembered sort: descending, then back to the page's order and cleared.
    await userEvent.click(button("Name"));
    expect(names()).toEqual(["Gamma", "Beta", "alpha"]);
    await userEvent.click(button("Name"));
    expect(names()).toEqual(["Beta", "alpha", "Gamma"]);
    expect(localStorage.getItem(sortKey("rules"))).toBeNull();
    second.unmount();

    localStorage.setItem(sortKey("rules"), JSON.stringify({ col: 0, label: "Gone", dir: "asc" }));
    render(<Rules sortId="rules" />);
    expect(names()).toEqual(["Beta", "alpha", "Gamma"]);
    expect(header("Name")).not.toHaveAttribute("aria-sort");
  });

  it("a sort picked in another tab shows here at once, and clearing the stored sort returns the page's order", () => {
    render(<Rules sortId="rules" />);
    expect(names()).toEqual(["Beta", "alpha", "Gamma"]);
    localStorage.setItem(sortKey("rules"), JSON.stringify({ col: 0, label: "Name", dir: "desc" }));
    fireEvent(window, Object.assign(new Event("storage"), { key: sortKey("rules") }));
    expect(names()).toEqual(["Gamma", "Beta", "alpha"]);
    expect(header("Name")).toHaveAttribute("aria-sort", "descending");
    localStorage.removeItem(sortKey("rules"));
    fireEvent(window, Object.assign(new Event("storage"), { key: sortKey("rules"), newValue: null }));
    expect(names()).toEqual(["Beta", "alpha", "Gamma"]);
    expect(header("Name")).not.toHaveAttribute("aria-sort");
  });

  it("sorts without storage when the browser has no sortId, and keeps the fold markup", async () => {
    render(<Rules fold />);
    await userEvent.click(button("Name"));
    expect(names()).toEqual(["alpha", "Beta", "Gamma"]);
    expect(localStorage.length).toBe(0);
    expect(table()).toHaveClass("fold-table");
    // Each named header has both the button (desktop) and the plain word (a folded table, for screen readers).
    expect(header("Name").querySelector(".sort-button")).not.toBeNull();
    expect(header("Name").querySelector(".sort-plain")).toHaveTextContent("Name");
  });

  it("skips cells marked data-sort-skip and sorts dates from a time element by dateTime", async () => {
    render(
      <Table head={["When"]} label="Dates">
        <tr role="row"><td role="cell"><time dateTime="2026-12-17">Dec 17</time></td></tr>
        <tr role="row"><td role="cell"><span data-sort-skip="">see</span><time dateTime="2026-12-15">Dec 15</time></td></tr>
        <tr role="row"><td role="cell"><time dateTime="2026-12-16">Dec 16</time></td></tr>
      </Table>
    );
    const t = screen.getByRole("table", { name: "Dates" });
    const dates = () => within(t).getAllByRole("row").slice(1).map((r) => r.querySelector("time")!.getAttribute("datetime"));
    await userEvent.click(within(t).getByRole("button", { name: "When" }));
    expect(dates()).toEqual(["2026-12-15", "2026-12-16", "2026-12-17"]);
  });
});
