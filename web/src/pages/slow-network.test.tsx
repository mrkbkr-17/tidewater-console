import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "@/App";
import { mockApi, type Answer } from "@/components/blocks/ops-testkit";
import { ApiError, READ_SECONDS, SLOW_READ, UNREACHABLE, UNREACHABLE_CHANGE } from "@/lib/api";
import { newClient } from "@/lib/client";
import { pageCode } from "@/lib/page-code";
import { SETUP_OVER } from "@/pages/first-run/Nudge";

// A slow or flaky network between the browser and the console, with the client the app
// really uses. The slow tool behind a working console is slow-tool.test.tsx.

const KILN = { id: "kiln", name: "Kiln (made up)", version: "1.0.0", answering: true, section: { label: "Kiln" }, request_types: [],
  tabs: [{ key: "heat", label: "Heat", kind: "summary", source: "/v1/pages/heat" }], agents: [] };
const NAMING = { file: "naming.yaml", exists: true, base: "b1", problem: null, services: [] };
const TAGS = { file: "tags.yaml", exists: true, base: "b1", problem: null, rules: [] };
const ANSWERS: Record<string, Answer> = {
  "/api/v1/plugins": { plugins: [KILN], registered: [], folder: null },
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
  "/api/v1/settings/naming": NAMING, "/api/v1/settings/tags": TAGS,
};
type Fault = "drop" | "hang" | null;
/** The made-up console, with a fault that can be put on any address and taken off again. */
function flaky(fault: (url: string, method: string) => Fault) {
  const calls = mockApi(ANSWERS);
  const well = globalThis.fetch;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    const f = fault(url, init?.method || "GET");
    if (f === "drop") return Promise.reject(new TypeError("Failed to fetch"));
    if (f === "hang") return new Promise<Response>((_, no) => init?.signal?.addEventListener("abort", () => no(new DOMException("aborted", "AbortError"))));
    return well(url, init);
  }));
  return calls;
}
function start(path: string) {
  localStorage.setItem(SETUP_OVER, "1");   // a browser that was here before
  window.history.pushState({}, "", "/app" + path);
  return render(<App client={newClient()} />);
}
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const main = () => within(screen.getByRole("main"));

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); localStorage.clear(); window.history.pushState({}, "", "/app/"); });

describe("pages while the network is slow", () => {
  it("Home says it is loading, then that the line is slow, then why, and comes back by itself", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let bad = true;
    flaky(() => (bad ? "hang" : null));
    start("/");
    expect(main().getByRole("status")).toHaveTextContent("Loading Home…");
    await tick(5_100);
    expect(main().getByRole("status")).toHaveTextContent("Still loading Home. The connection or the console is slow");
    await tick(READ_SECONDS * 1000);
    expect(await screen.findByTestId("me-problem")).toHaveTextContent("The console could not reach its server");
    bad = false;
    // A look already on its way hangs for its 15 seconds; the next is 5 seconds later.
    await tick(26_000);
    expect(await screen.findByText(/^Good (morning|afternoon|evening), Robin/)).toBeInTheDocument();
    expect(screen.queryByTestId("me-problem")).toBeNull();
  });

  it("Home claims nothing it has not read: no 'All clear', no 'None reported'", async () => {
    flaky((url) => (/needs|agents|pages/.test(url) ? "hang" : null));
    start("/");
    const numbers = await screen.findByText("Health checks passing");
    expect(numbers).toBeInTheDocument();
    expect(screen.queryByText("All clear")).toBeNull();
    expect(screen.queryByText("None reported")).toBeNull();
    expect(screen.queryByText("No checks reported yet")).toBeNull();
    expect(screen.getAllByText("Loading…").length).toBeGreaterThanOrEqual(3);
  });

  it.each([["/settings/naming", "/api/v1/settings/naming"], ["/settings/tags", "/api/v1/settings/tags"],
    ["/p/kiln/heat", "/api/v1/plugins"], ["/services", "/api/v1/plugins"], ["/agents/kiln/x", "/api/v1/plugins/agents"],
  ])("%s: a read that is dropped gives the reason and Try again, which works", async (path, api) => {
    let bad = true;
    flaky((url) => (bad && url === api ? "drop" : null));
    start(path);
    const again = await main().findByRole("button", { name: "Try again" });
    expect(main().getByText(UNREACHABLE)).toBeInTheDocument();
    bad = false;
    await userEvent.click(again);
    await waitFor(() => expect(screen.queryByText(UNREACHABLE)).toBeNull());
    expect(screen.queryByText(/^Loading/)).toBeNull();
  });
});

describe("the browser says it is offline", () => {
  it("a read is still made, so a console on this machine opens", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    window.dispatchEvent(new Event("offline"));
    try {
      flaky(() => null);
      start("/settings/naming");
      expect(await main().findByRole("heading", { level: 1 })).toBeInTheDocument();
    } finally { window.dispatchEvent(new Event("online")); }
  });

  it("a change fails at once and is not sent by itself when the network is back", async () => {
    window.dispatchEvent(new Event("offline"));
    try {
      const client = newClient();
      const send = vi.fn(async () => { throw new ApiError(0, UNREACHABLE_CHANGE); });
      const m = client.getMutationCache().build(client, { mutationFn: send });
      await expect(m.execute(undefined)).rejects.toMatchObject({ message: UNREACHABLE_CHANGE });
      window.dispatchEvent(new Event("online"));
      await new Promise((go) => setTimeout(go, 50));
      expect(send).toHaveBeenCalledTimes(1);
    } finally { window.dispatchEvent(new Event("online")); }
  });
});

it("a read that got no answer is not asked for again at once; one the console refused is, once", () => {
  const retry = newClient().getDefaultOptions().queries!.retry as (n: number, e: Error) => boolean;
  expect(retry(0, new ApiError(0, SLOW_READ))).toBe(false);
  expect(retry(0, new ApiError(502, "x"))).toBe(true);
  expect(retry(1, new ApiError(502, "x"))).toBe(false);
});

it("a page's code that never comes fails like one that was dropped", async () => {
  vi.useFakeTimers();
  const p = pageCode(() => new Promise(() => {})).catch((e: Error) => e.message);
  await vi.advanceTimersByTimeAsync(READ_SECONDS * 1000);
  expect(await p).toMatch(/dynamically imported module/);
  vi.useRealTimers();
  expect(await pageCode(async () => 7)).toBe(7);
});
