import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanFields, DetailView } from "@/components/blocks/plugin-kit";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { Problem } from "@/components/blocks/page-head";
import { because } from "@/components/blocks/tool-read";
import { ApiError, getJson } from "@/lib/api";
import { LINE_MAX, shorten, WORDS_MAX } from "@/lib/limits";
import { lostWords } from "@/lib/lost";
import { cleanPage } from "@/lib/page-shape";
import type { PageDoc } from "@/lib/plugins";

// A made-up tool, Forge, that is slow, silent or sends what cannot be read or is far too long.

afterEach(() => { vi.unstubAllGlobals(); });
const WHY = "Forge: it took too long to answer", NEXT = "Try again in a minute. If it stays slow, look at the tool under Operate in the menu.";
const late = { status: 502, body: { error: WHY, next: NEXT, details: "The answer was not valid JSON." } };
const LONG = "molten iron ".repeat(50_000);
const TOOL = { "/api/v1/plugins": { plugins: [{ id: "forge", name: "Forge", version: "1", answering: true, request_types: [], section: { label: "Forge" },
  tabs: [{ key: "forge", label: "Forge", kind: "summary", source: "/v1/pages/forge" }], agents: [] }], registered: [], folder: null },
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] } };
const PAGE = "/api/v1/plugins/forge/pages/forge";

describe("what to try", () => {
  it("is read from the answer, and only when it is words", async () => {
    mockApi({ "/a": () => late, "/b": () => ({ status: 502, body: { error: WHY, next: { a: 1 } } }) });
    await expect(getJson("/a")).rejects.toMatchObject({ message: WHY, next: NEXT });
    await expect(getJson("/b")).rejects.toMatchObject({ message: WHY, next: undefined });
  });

  it("stands under the reason, before the folded Details", () => {
    const { rerender } = render(<Problem error={new ApiError(502, WHY, {}, "The answer was not valid JSON.", NEXT)} />);
    expect(screen.getByRole("alert")).toHaveTextContent(WHY);
    expect(screen.getByTestId("problem-next")).toHaveTextContent(NEXT);
    expect(screen.getByTestId("problem-details")).toHaveTextContent("not valid JSON");
    rerender(<Problem error={new ApiError(502, WHY, {}, undefined, NEXT)} />);
    expect(screen.getByTestId("problem-next")).toBeInTheDocument();
    expect(screen.queryByText("Details")).toBeNull();
    rerender(<Problem error={new ApiError(502, WHY)} />);
    expect(screen.queryByTestId("problem-next")).toBeNull();
  });

  it("follows the reason in a card's own sentence", () => {
    expect(because(new ApiError(502, WHY, {}, undefined, NEXT))).toBe(` ${WHY}. ${NEXT}`);
    expect(because(new Error("No."))).toBe(" No.");
  });

  it("is on the tool's page and on its card on Home", async () => {
    mockApi({ ...TOOL, [PAGE]: () => late });
    const { unmount } = openAt("/p/forge/forge");
    expect(await screen.findByTestId("problem-next")).toHaveTextContent(NEXT);
    unmount();
    openAt("/");
    expect(await screen.findByTestId("numbers-failed")).toHaveTextContent(`Its numbers could not be read just now. ${WHY}. ${NEXT}`);
  });

  it("is on the card of a plan that could not be made", async () => {
    mockApi({ ...TOOL, [PAGE]: { kind: "summary", title: "Forge", actions: [{ key: "bank", label: "Bank it", plan: { action: "bank" } }] },
      "POST /api/v1/plugins/forge/plan": () => late });
    openAt("/p/forge/forge");
    await userEvent.click(await screen.findByRole("button", { name: "Bank it" }));
    const sheet = await screen.findByTestId("sheet");
    expect(await within(sheet).findByTestId("problem-next")).toHaveTextContent(NEXT);
  });
});

it("a change whose answer could not be read: the page behind it is read again", async () => {
  let reads = 0;
  mockApi({ ...TOOL, [PAGE]: () => { reads++; return { body: { kind: "summary", title: "Forge", actions: [{ key: "bank", label: "Bank it", plan: { action: "bank" } }] } }; },
    "POST /api/v1/plugins/forge/plan": { status: "planned", plan: { action: "bank" }, summary: ["1. Bank"] },
    "POST /api/v1/plugins/forge/apply": () => ({ status: 502, body: { error: "Forge: it sent an answer the console cannot read. The change may still go through: look again before you redo it.", details: "The answer was not valid JSON." } }) });
  openAt("/p/forge/forge");
  await userEvent.click(await screen.findByRole("button", { name: "Bank it" }));
  const confirm = await screen.findByRole("button", { name: "Make these changes" });
  await waitFor(() => expect(confirm).toBeEnabled());
  const before = reads;
  await userEvent.click(confirm);
  expect(await within(screen.getByTestId("sheet")).findByRole("alert")).toHaveTextContent("look again before you redo it");
  await waitFor(() => expect(reads).toBeGreaterThan(before));
});

it("a save nobody knows the end of: the tool's reason is a sentence of its own", () => {
  expect(lostWords(new ApiError(502, "Forge: it did not answer"))).toMatch(/^Forge: it did not answer\. It is not known/);
  expect(lostWords(new ApiError(502, "Forge: it did not answer."))).toMatch(/^Forge: it did not answer\. It is not known/);
});

describe("one text that is far too long", () => {
  it("is cut with dots, never through a letter", () => {
    expect(shorten("short")).toBe("short");
    expect(shorten("x".repeat(WORDS_MAX))).toHaveLength(WORDS_MAX);
    expect(shorten("abc", 2)).toBe("ab…");
    expect(shorten("a\u{1F525}b", 2)).toBe("a…");
  });

  it("is cut on a page, which says so; keys and addresses stay whole", () => {
    const key = "k".repeat(WORDS_MAX + 9);
    const doc = cleanPage({ kind: "list", title: LONG, rows: [{ key, title: LONG, open: "/v1/pages/" + key }] })!;
    expect(doc.title).toHaveLength(WORDS_MAX + 1);
    expect(doc.rows![0].title).toHaveLength(WORDS_MAX + 1);
    expect(doc.rows![0]).toMatchObject({ key, open: "/v1/pages/" + key });
    expect(doc.tooLong).toBe(true);
    expect(cleanPage({ kind: "summary", title: "Forge", line: "x".repeat(WORDS_MAX) })!.tooLong).toBeUndefined();
    expect(String(cleanPage({ kind: "summary", title: "Forge", cards: [{ label: "a", value: LONG }] })!.cards![0].value)).toHaveLength(WORDS_MAX + 1);
  });

  it("a chat message may be longer, up to its own limit", () => {
    const lines = (n: number) => (cleanPage({ kind: "chat", title: "Chat", lines: [{ text: "x".repeat(n) }] }) as unknown as { lines: { text: string }[]; tooLong?: boolean });
    expect(lines(LINE_MAX).lines[0].text).toHaveLength(LINE_MAX);
    expect(lines(LINE_MAX).tooLong).toBeUndefined();
    expect(lines(LINE_MAX + 5)).toMatchObject({ tooLong: true });
  });

  it("is cut in a form's words, never in its key or its starting value", () => {
    const [f] = cleanFields([{ key: "a", label: LONG, help: LONG, kind: "text", default: LONG }]);
    expect(f.label).toHaveLength(WORDS_MAX + 1);
    expect(f.help).toHaveLength(WORDS_MAX + 1);
    expect(f).toMatchObject({ key: "a", default: LONG });
  });

  it("is cut in a fact, but a fact to copy is copied whole", () => {
    const many = Array.from({ length: 20_000 }, (_, i) => i);
    const view = (copy?: boolean) => render(<DetailView doc={{ kind: "detail", title: "Forge", facts: [{ label: "Log", value: many, copy }] } as unknown as PageDoc} run={() => {}} plugin="forge" />);
    const { container, unmount } = view();
    expect(container.querySelector("dd")!.textContent).toHaveLength(WORDS_MAX + 1);
    unmount();
    expect(view(true).container.querySelector("dd")!.textContent).toContain(JSON.stringify(many));
  });
});
