import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "./ops-testkit";
import { askFor, fileApi, fileName, joined, type FilePart } from "@/lib/list-file";
import { cleanPage } from "@/lib/page-shape";
import type { ListFile } from "@/lib/plugins";
import { CATALOG_TOOL, catalogAnswer } from "@/test/catalog-answer";

// Download as CSV on a list: what the button says, one file from its parts, Stop, Try again, and lists without a file. Made-up rows only.

const BOM = String.fromCharCode(0xfeff);
const FILE: ListFile = { source: "/v1/pages/csv/boats", name: "ferry-boats", filters: { pier: "pier", kind: { key: "type", values: { "Big ones": "big" } } } };
const TOOL = { id: "ferry", name: "Ferry", version: "1", answering: true, section: { label: "Ferry" }, request_types: [], agents: [], now_checks: [],
  tabs: [{ key: "boats", label: "Boats", kind: "list", source: "/v1/pages/boats", find: true }] };
const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `b${i}`, title: `Boat ${i}`, status: "Open", tone: "ok", facets: { pier: i % 2 ? "East" : "West", odd: "x" } }));
const part = (lines: string[], more: Partial<FilePart> = {}) => ({ text: `${BOM}Name,Pier\n${lines.map((l) => l + "\n").join("")}`, rows: lines.length, after: null, total: lines.length, read_at: "2026-12-24T19:40:00Z", ...more });
let saved: { name: string; blob: Blob }[] = [];
beforeEach(() => {
  saved = [];
  let last: Blob;
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => { last = b; return "blob:x"; }, revokeObjectURL: () => {} }));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { saved.push({ name: this.download, blob: last }); });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function show(list: Record<string, unknown>, file: Answer = part(["a,East"]), query = "") {
  const calls = mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: "/plugins.d" },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/ferry/pages/boats": { contract: "v1", kind: "list", title: "Boats", noun: { one: "boat", many: "boats" }, filters: [{ key: "pier", label: "Pier" }, { key: "odd", label: "Odd" }], file: FILE, ...list },
    "/api/v1/plugins/ferry/list-file/csv/boats": file,
  });
  openAt("/p/ferry/boats" + query);
  return () => calls.filter((c) => c.url.includes("/list-file/")).map((c) => c.url.split("/list-file/")[1]);
}
const box = () => screen.findByTestId("list-download");
const button = async () => within(await box()).getByRole("button", { name: "Download as CSV" });
const card = () => screen.findByRole("dialog");
const text = async (b: Blob) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(await new Response(b).arrayBuffer());

describe("what the button says", () => {
  it.each([
    [{ rows: rows(12) }, "", "All 12 boats"], [{ rows: rows(1) }, "", "The one here"],
    [{ rows: rows(12) }, "?f.pier=East", "Only the 6 boats you filtered"], [{ rows: rows(12) }, "?q=nothing-like-it", "Nothing to download"],
    [{ rows: [] }, "", "Nothing to download"], [{ rows: rows(12) }, "?f.pier=East&f.odd=x", "The whole list, not only what you filtered"],
    [{ rows: rows(12), file: { ...FILE, whole: true } }, "?q=boat", "The whole list, not only what you filtered"],
  ])("%#: %s", async (list, query, words) => {
    show(list, undefined, query);
    expect(await within(await box()).findByText(words)).toBeInTheDocument();
    if (words === "Nothing to download") expect(await button()).toBeDisabled(); else expect(await button()).toBeEnabled();
  });

  it.each([[undefined], [null], ["yes"], [{ source: "/v1/pages/csv/boats" }], [{ source: "https://elsewhere.example/x", name: "x" }], [{ source: "/v1/pages/../plan", name: "x" }]])(
    "a list whose tool hands out no file, or an odd one, has no button: %j", async (file) => {
      show({ rows: rows(3), file });
      expect(await screen.findByText("Boat 1")).toBeInTheDocument();
      expect(screen.queryByText("Download as CSV")).toBeNull();
    });
});

describe("the file", () => {
  it("a short one is saved at once, narrowed as the page is", async () => {
    const asked = show({ rows: rows(12) }, part(["a,East", "b,East"]), "?q=boat&f.pier=East");
    await userEvent.click(await button());
    expect(await screen.findByText("Downloaded ferry-boats-2026-12-24.csv, 2 boats.")).toBeInTheDocument();
    expect(asked()).toEqual(["csv/boats?search=boat&pier=East"]);
    expect(saved.map((s) => s.name)).toEqual(["ferry-boats-2026-12-24.csv"]);
    expect(await text(saved[0].blob)).toBe(`${BOM}Name,Pier\na,East\nb,East\n`);
  });

  it("what could not be read is said after it", async () => {
    show({ rows: rows(2) }, part(["a,East"], { unread: "us-west-2 could not be read." }));
    await userEvent.click(await button());
    const c = within(await card());
    expect(c.getByText("The file is ready", { selector: "h2 *" })).toBeInTheDocument();
    expect(c.getByText("us-west-2 could not be read.")).toBeInTheDocument();
  });

  it("over 5,000 rows it asks first, then joins the parts with one heading", async () => {
    const asked = show({ rows: rows(5001), file: { ...FILE, slow: { over: 5000, line: "This takes long." } } }, (url: string) => ({
      body: url.includes("after=k1") ? part(["b,West"], { total: 2 }) : part(["a,East"], { after: "k1", total: 2 }) }));
    await userEvent.click(await button());
    const c = within(await card());
    expect(c.getByText(/It is put together from 2 parts/)).toBeInTheDocument();
    expect(c.getByText("This takes long.")).toBeInTheDocument();
    expect(asked()).toEqual([]);
    await userEvent.click(c.getByRole("button", { name: "Download as CSV" }));
    expect(await screen.findByText("ferry-boats-2026-12-24.csv")).toBeInTheDocument();
    expect(asked()).toEqual(["csv/boats", "csv/boats?after=k1"]);
    expect(await text(saved[0].blob)).toBe(`${BOM}Name,Pier\na,East\nb,West\n`);
  });

  it("a short page whose file has more parts asks once the first is there, and reads it once", async () => {
    const asked = show({ rows: rows(3) }, (url: string) => ({ body: url.includes("after=") ? part(["b,West"], { total: null }) : part(["a,East"], { after: "k1", total: null }) }));
    await userEvent.click(await button());
    expect(await screen.findByText(/put together from several parts/)).toBeInTheDocument();
    await userEvent.click(within(await card()).getByRole("button", { name: "Download as CSV" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(asked()).toEqual(["csv/boats", "csv/boats?after=k1"]);
  });

  it("a part that fails saves nothing; Try again goes on from there", async () => {
    let down = true;
    const asked = show({ rows: rows(5001) }, (url: string) => (!url.includes("after=") ? { body: part(["a,East"], { after: "k1", total: 2 }) }
      : down ? { status: 502, body: { error: "Ferry: it did not answer" } } : { body: part(["b,West"], { total: 2 }) }));
    await userEvent.click(await button());
    await userEvent.click(within(await card()).getByRole("button", { name: "Download as CSV" }));
    expect(await screen.findByText("It stopped at part 2 of 2. Nothing was saved on your computer.")).toBeInTheDocument();
    expect(screen.getByText("Ferry: it did not answer")).toBeInTheDocument();
    expect(saved).toHaveLength(0);
    down = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(asked()).toEqual(["csv/boats", "csv/boats?after=k1", "csv/boats?after=k1"]);
  });

  it("Stop ends it, and nothing is saved", async () => {
    show({ rows: rows(5001) }, part(["a,East"], { after: "k1", total: 2 }));
    const real = globalThis.fetch;
    let gone = false;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => (!String(url).includes("after=") ? real(url, init)
      : new Promise<Response>((_, no) => init?.signal?.addEventListener("abort", () => { gone = true; no(new DOMException("left", "AbortError")); })))));
    await userEvent.click(await button());
    await userEvent.click(within(await card()).getByRole("button", { name: "Download as CSV" }));
    expect(await screen.findByText(/^Part 2 of 2\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(gone).toBe(true);
    expect(saved).toHaveLength(0);
  });
});

describe("the Catalog", () => {
  const catalog = (csv: boolean, query = "") => {
    mockApi({
      "/api/v1/plugins": { plugins: [CATALOG_TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
      "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
      "/api/v1/plugins/catalog/pages/": (url: string) => {
        const path = url.split("/pages/")[1], body = catalogAnswer(path);
        if (!body) return { status: 404, body: { error: "Catalog: no such page" } };
        return { body: csv && path === "export" ? { ...body, data: { ...(body.data as object), csv: "/v1/pages/csv" } } : body };
      },
      "/api/v1/plugins/catalog/list-file/csv": part(["a,b", "a,c"], { total: null }),
    });
    openAt("/p/catalog/catalog-list" + query);
  };
  it("gives its whole file, and says so when the page is filtered", async () => {
    catalog(true, "?q=refund");
    expect(await within(await box()).findByText("The whole catalog, not only what you filtered")).toBeInTheDocument();
    await userEvent.click(await button());
    expect(await screen.findByText("Downloaded catalog-2026-12-24.csv, 10 entries.")).toBeInTheDocument();
  });
  it("an older Catalog, with no such file, has no button", async () => {
    catalog(false);
    expect(await screen.findByRole("link", { name: "sales.orders" })).toBeInTheDocument();
    expect(screen.queryByText("Download as CSV")).toBeNull();
  });
});

describe("its parts", () => {
  it("asks in the file's own words, and not at all narrowed when it does not know one", () => {
    expect(askFor(FILE, " two words ", { pier: ["East", "West"], kind: ["Big ones"] })).toEqual([["search", "two words"], ["pier", "East"], ["pier", "West"], ["type", "big"]]);
    expect(askFor(FILE, "", {})).toEqual([]);
    for (const picked of [{ odd: ["x"] }, { kind: ["Small ones"] }, { constructor: ["x"] }] as Record<string, string[]>[]) expect(askFor(FILE, "", picked)).toBeNull();
  });
  it("never joins parts with other headings", () => {
    expect(() => joined([part(["a"]), { ...part(["b"]), text: "Other\nb\n" }])).toThrow("changed its columns");
  });
  it("names the file plainly", () => {
    expect(fileName({ source: "", name: "../a b" }, "2026-12-24T01:00:00Z")).toBe("a-b-2026-12-24.csv");
    expect(fileName({ source: "", name: "x" })).toMatch(/^x-\d{4}-\d\d-\d\d\.csv$/);
    expect(fileApi("a b", "/v1/pages/csv/x")).toBe("/api/v1/plugins/a%20b/list-file/csv/x");
    expect(fileApi("a", "/v1/pages/csv/x?after=1")).toBeNull();
  });
  it("odd filters of a page's file are left out", () => {
    expect(cleanPage({ kind: "list", title: "x", file: { ...FILE, filters: { a: 1, b: "b", c: { key: "c" } } } })?.file?.filters).toEqual({ b: "b" });
  });
});
