import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";

// A tool that never answers: the pages that are read again on their own keep
// the reason on screen while they ask. React Query forgets a failure with no data when it asks again, so these pages
// went back to "Loading" for the whole of each wait.

const KILN = { id: "kiln", name: "Kiln (made up)", version: "1.0.0", answering: true, section: { label: "Kiln" }, request_types: [],
  tabs: [{ key: "heat", label: "Heat", kind: "summary", source: "/v1/pages/heat" }], agents: [{ key: "firing", label: "Firing" }] };
const ROW = { plugin: "kiln", key: "firing", label: "Firing", tone: "ok", line: "Fired.", last_run: null, next_run: null, tab: "heat", page: "/v1/pages/firing" };
const LATE = "Kiln (made up): it took too long to answer";
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The page at `path` fails its first read and is then never answered; counts the reads. */
function failThenHang(path: string) {
  const count = { n: 0 };
  mockApi({
    "/api/v1/plugins": { plugins: [KILN], registered: [], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [ROW] },
    "/api/v1/catalog": { tools: [] },
  } as Record<string, Answer>);
  const others = globalThis.fetch;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (url !== path) return others(url, init);
    count.n += 1;
    return count.n === 1 ? Promise.resolve(new Response(JSON.stringify({ error: LATE }), { status: 502 })) : new Promise<Response>(() => {});
  }));
  return count;
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear(); });

describe("A tool that never answers, read again on its own", () => {
  it("the agent page keeps the reason while it asks again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const reads = failThenHang("/api/v1/plugins/kiln/pages/firing");
    openAt("/agents/kiln/firing");
    expect(await screen.findByRole("alert")).toHaveTextContent(LATE);
    await tick(31_000);
    await waitFor(() => expect(reads.n).toBe(2));
    expect(screen.getByRole("alert")).toHaveTextContent(LATE);
    expect(screen.getByRole("button", { name: "Asking again…" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByText(/^Loading/)).toBeNull();
  });

  it("Home's card keeps the reason while it asks again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const reads = failThenHang("/api/v1/plugins/kiln/pages/heat");
    openAt("/");
    expect(await screen.findByTestId("numbers-failed")).toHaveTextContent(LATE);
    await tick(61_000);
    await waitFor(() => expect(reads.n).toBe(2));
    expect(screen.getByTestId("numbers-failed")).toHaveTextContent(LATE);
    expect(screen.queryByText("Loading its numbers…")).toBeNull();
  });
});
