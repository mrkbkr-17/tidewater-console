import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { BUSY_ASKS, BUSY_SPREAD_MS, BY_CODE } from "@/lib/api";

// After a busy answer a page read tries again by itself. The console answers 429 with
// Retry-After when it has too many requests at work (tidewater_console/held.py); nothing was done, and it names the wait.
// With a made-up tool (Kiln): its page opens by itself once the squeeze is over, and says busy only when it lasts.

const KILN = { id: "kiln", name: "Kiln (made up)", version: "1.0.0", answering: true, section: { label: "Kiln" }, request_types: [],
  tabs: [{ key: "heat", label: "Heat", kind: "summary", source: "/v1/pages/heat" }] };
const HEAT = { contract: "v1", kind: "summary", title: "Heat", cards: [{ label: "Degrees", value: 1180 }] };
const PAGE = "/api/v1/plugins/kiln/pages/heat";
const WAIT = 5;
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The console's own busy answer, as held.py sends it. */
const busy = () => new Response(JSON.stringify({ error: BY_CODE[429] }), { status: 429,
  headers: { "Content-Type": "application/json", "Retry-After": String(WAIT) } });

/** A console that answers the tool's page busy the first `times` times it is asked. Returns how often it was asked. */
function world(times: number) {
  mockApi({
    "/api/v1/plugins": { plugins: [KILN] },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [] },
    [PAGE]: HEAT,
  });
  const base = globalThis.fetch;
  const asked = { page: 0 };
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) =>
    (url === PAGE && ++asked.page <= times ? Promise.resolve(busy()) : base(url, init))));
  return asked;
}
/** Every sentence the page showed on the way. */
function watch() {
  const said: string[] = [];
  const eye = new MutationObserver(() => said.push(document.body.textContent || ""));
  eye.observe(document.body, { childList: true, subtree: true, characterData: true });
  return { said, stop: () => eye.disconnect() };
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear(); window.history.pushState({}, "", "/app/"); });

describe("A page read that gets a busy answer", () => {
  it("is asked again by itself after the wait the console names; the page opens and never says busy", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const asked = world(1);
    const eye = watch();
    openAt("/p/kiln/heat");
    await waitFor(() => expect(asked.page).toBe(1));
    await tick(WAIT * 1000 - 500);
    expect(asked.page).toBe(1);                       // not before the wait is over
    expect(screen.queryByText("1,180")).toBeNull();
    // Well before the 15 seconds after which a page that failed is read again anyway.
    await tick(500 + BUSY_SPREAD_MS + 200);
    expect(await within(screen.getByRole("main")).findByText("1,180")).toBeInTheDocument();
    expect(asked.page).toBe(2);
    eye.stop();
    expect(eye.said.filter((s) => s.includes("The console is busy"))).toEqual([]);
  });

  it("says busy, with its Try again, when the console is still busy after the tries", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const asked = world(99);
    openAt("/p/kiln/heat");
    await waitFor(() => expect(asked.page).toBe(1));
    await tick(BUSY_ASKS * (WAIT * 1000 + BUSY_SPREAD_MS) + 200);
    const main = screen.getByRole("main");
    expect(await within(main).findByText(/The console is busy\. Try again in a minute\./)).toBeInTheDocument();
    expect(within(main).getByRole("button", { name: /Try again/ })).toBeInTheDocument();
    expect(asked.page).toBe(1 + BUSY_ASKS);
  });
});
