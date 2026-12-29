import { act, render, screen, waitFor, within } from "@testing-library/react";
import { lazy, Suspense } from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "@/App";
import { ADMIN_ME, mockApi } from "@/components/blocks/ops-testkit";
import { BUSY_ASKS, BY_CODE, getJson, LOOK_SECONDS, READ_SECONDS } from "@/lib/api";
import { newClient } from "@/lib/client";
import { CodeBusy, failedFile, pageCode } from "@/lib/page-code";
import { AWAY_POLL, LOOK_POLL } from "@/lib/queries";
import { AWAY_WORDS, BACK_AGAIN } from "./AwayBar";
import { PageBoundary } from "./ErrorBoundary";

// The console goes away while a page is open. A server really stopped: web/e2e/tests/console-stops.spec.ts.

const TAGS = { file: "tags.yaml", exists: true, base: "b1", problem: null, rules: [] };
type Way = "there" | "gone" | "hangs" | "proxy" | "signed out";
function world(): { way: Way; asked: string[] } {
  const w = { way: "there" as Way, asked: [] as string[] };
  mockApi({ "/api/v1/me": ADMIN_ME, "/api/v1/plugins": { plugins: [], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] }, "/api/v1/settings/tags": TAGS });
  const well = globalThis.fetch;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    w.asked.push(url);
    if (w.way === "gone") return Promise.reject(new TypeError("Failed to fetch"));
    if (w.way === "signed out") return Promise.resolve(new Response("{}", { status: 401 }));
    if (w.way === "proxy") return Promise.resolve(new Response("<html>502</html>", { status: 502 }));
    if (w.way === "hangs") return new Promise<Response>((_, no) => init?.signal?.addEventListener("abort", () => no(new DOMException("aborted", "AbortError"))));
    return well(url, init);
  }));
  return w;
}
const start = () => { window.history.pushState({}, "", "/app/settings/tags"); return render(<App client={newClient()} />); };
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const bar = () => screen.getByTestId("console-away");
const opened = () => screen.findByRole("button", { name: "Add a tag" });

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.pushState({}, "", "/app/"); });

describe("the console goes away while a page is open", () => {
  it.each(["gone", "proxy"] as const)("%s: said at the page's own next look, the page kept; over within one look, and what is shown is read again", async (way) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const w = world();
    start();
    await opened();
    expect(bar()).toBeEmptyDOMElement();
    w.way = way;
    await tick(LOOK_POLL + 3_000);
    expect(bar()).toHaveTextContent(AWAY_WORDS);
    expect(document.documentElement).toHaveAttribute("data-away");
    expect(screen.getByRole("button", { name: "Add a tag" })).toBeInTheDocument();
    expect(screen.queryByTestId("me-problem")).toBeNull();
    w.way = "there";
    w.asked = [];
    for (let s = 0; s < AWAY_POLL / 1_000 + 2 && bar().childElementCount; s++) await tick(1_000);
    expect(bar()).toBeEmptyDOMElement();
    expect(document.documentElement).not.toHaveAttribute("data-away");
    expect(screen.getByText(BACK_AGAIN)).toBeInTheDocument();
    expect(w.asked).toContain("/api/v1/settings/tags");
  });

  it("a line that takes no answer: said too, and a look that hangs does not hold up the way back", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const w = world();
    start();
    await opened();
    w.way = "hangs";
    await tick(LOOK_POLL + (READ_SECONDS / 2) * 1_000 + 1_000);
    expect(bar()).toHaveTextContent(AWAY_WORDS);
    await tick(AWAY_POLL);
    w.way = "there";
    await tick(LOOK_SECONDS * 1_000 + AWAY_POLL + 1_000);
    expect(bar()).toBeEmptyDOMElement();
  });

  it("a console started anew has ended the sign-in: the prompt says why in place of the line, and the page goes on after it", async () => {
    const w = world();
    start();
    await opened();
    w.way = "gone";
    act(() => { window.dispatchEvent(new Event("offline")); });
    await waitFor(() => expect(bar()).toHaveTextContent(AWAY_WORDS), { timeout: 4_000 });
    w.way = "signed out";
    expect(await screen.findByTestId("sign-in-prompt", {}, { timeout: 8_000 })).toHaveTextContent("When it restarts, everyone has to sign in again.");
    expect(bar()).toBeEmptyDOMElement();
    w.way = "there";
    act(() => { window.dispatchEvent(new Event("focus")); });
    await waitFor(() => expect(screen.queryByTestId("sign-in-prompt")).toBeNull());
    expect(bar()).toBeEmptyDOMElement();
    expect(screen.getByRole("button", { name: "Add a tag" })).toBeInTheDocument();
  }, 15_000);

  it("anything else that gets no answer, and the browser's word that the network is gone, have the page look at once", async () => {
    const w = world();
    start();
    await opened();
    w.way = "gone";
    act(() => { window.dispatchEvent(new Event("offline")); });
    await waitFor(() => expect(bar()).toHaveTextContent(AWAY_WORDS), { timeout: 4_000 });
  });

  it("the network is gone but the console, on this computer, answers: nothing is said", async () => {
    const w = world();
    start();
    await opened();
    w.asked = [];
    act(() => { window.dispatchEvent(new Event("offline")); });
    await waitFor(() => expect(w.asked).toContain("/api/v1/me"));
    expect(bar()).toBeEmptyDOMElement();
  });

  it("a save that gets no answer has the page look at once, and what was typed stays", async () => {
    const w = world();
    start();
    await userEvent.click(await opened());
    await userEvent.type(screen.getByLabelText(/^Name/), "team");
    w.way = "gone";
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(bar()).toHaveTextContent(AWAY_WORDS), { timeout: 5_000 });
    expect(screen.getByLabelText(/^Name/)).toHaveValue("team");
  }, 10_000);
});

describe("a tool that failed is not the console being away", () => {
  const PAGE = "/api/v1/plugins/kettle/pages/boil";
  /** A page open, then one read of a tool's page answered so: every address asked from that read on. */
  async function read(answer: () => Response): Promise<string[]> {
    world();
    const well = globalThis.fetch;
    const asked: string[] = [];
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => { asked.push(url); return url === PAGE ? Promise.resolve(answer()) : well(url, init); }));
    const client = newClient();
    window.history.pushState({}, "", "/app/settings/tags");
    render(<App client={client} />);
    await opened();
    asked.length = 0;
    await client.fetchQuery({ queryKey: ["kettle"], queryFn: () => getJson(PAGE), retry: false }).catch(() => undefined);
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    return asked;
  }

  it("the console's marked answer about it does not have the page ask whether the console is there, and nothing is said", async () => {
    const asked = await read(() => new Response(JSON.stringify({ error: "Kettle: something went wrong on its side", about: "tool", details: "HTTP 502" }),
      { status: 502, headers: { "Content-Type": "application/json" } }));
    expect(asked).not.toContain("/api/v1/me");
    expect(bar()).toBeEmptyDOMElement();
  });

  it("an answer from something in front of the console still has it ask", async () => {
    expect(await read(() => new Response("<html>502</html>", { status: 502 }))).toContain("/api/v1/me");
  });
});

describe("a page's code while the console is away", () => {
  it("waits for the console, then is fetched again", async () => {
    vi.useFakeTimers();
    const w = world();
    w.way = "gone";
    const load = vi.fn(async () => { if (w.way === "gone") throw new TypeError("Failed to fetch dynamically imported module"); return "page"; });
    const p = pageCode(load);
    await vi.advanceTimersByTimeAsync(AWAY_POLL * 3);
    expect(load.mock.calls.length).toBeGreaterThan(2);
    w.way = "there";
    await vi.advanceTimersByTimeAsync(AWAY_POLL);
    expect(await p).toBe("page");
  });

  it("knows the console's own file in a browser's words, and nothing else", () => {
    const own = window.location.origin + "/app/assets/Tags-x1.js";
    expect(failedFile(new TypeError("Failed to fetch dynamically imported module: " + own))).toBe(own);
    expect(failedFile(new TypeError(`error loading dynamically imported module: ${own}?again=2`))).toBe(own);
    expect(failedFile(new TypeError("Failed to fetch dynamically imported module: https://elsewhere.test/app/assets/x.js"))).toBeNull();
    expect(failedFile(new TypeError("Importing a module script failed."))).toBeNull();
    expect(failedFile("a word")).toBeNull();
  });

  it("with the console there, a file that is gone is given up after the second try", async () => {
    world();
    const load = vi.fn(async () => { throw new TypeError("Failed to fetch dynamically imported module"); });
    await expect(pageCode(load)).rejects.toThrow(/dynamically imported/);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

// A busy console refuses a page's code like any request (429, Retry-After); the browser
// only says the fetch failed. A console really made busy: web/e2e/tests/busy-answer.spec.ts.
describe("a page's code while the console is busy", () => {
  const GONE = () => new TypeError("Failed to fetch dynamically imported module");
  /** The console answers busy to everything (the look included) while w.busy, naming `after`. */
  const busyWorld = (after: string | null = "5") => {
    const w = { busy: true, looks: 0 };
    vi.spyOn(Math, "random").mockReturnValue(0);
    vi.stubGlobal("fetch", vi.fn(async () => {
      w.looks++;
      return w.busy ? new Response(JSON.stringify({ error: BY_CODE[429] }), { status: 429, headers: after === null ? {} : { "Retry-After": after } })
        : new Response(JSON.stringify(ADMIN_ME), { status: 200 });
    }));
    return w;
  };

  it("is asked for again by itself after the wait the console names, not before", async () => {
    vi.useFakeTimers();
    const w = busyWorld();
    const load = vi.fn(async () => { if (w.busy) throw GONE(); return "page"; });
    const p = pageCode(load);
    await vi.advanceTimersByTimeAsync(4_900);
    expect(load).toHaveBeenCalledTimes(1);
    w.busy = false;
    await vi.advanceTimersByTimeAsync(100);
    expect(await p).toBe("page");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("a busy try does not count as the one try with the console there", async () => {
    vi.useFakeTimers();
    const w = busyWorld();
    const load = vi.fn(async () => { if (w.busy || load.mock.calls.length < 5) throw GONE(); return "page"; });
    const p = pageCode(load);
    await vi.advanceTimersByTimeAsync(10_000);   // busy twice
    expect(load).toHaveBeenCalledTimes(3);
    w.busy = false;                               // then dropped once with the console there: fetched once more
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await p).toBe("page");
    expect(load).toHaveBeenCalledTimes(5);
  });

  it("still busy after three more tries: given up as busy, not as a file that is gone", async () => {
    vi.useFakeTimers();
    busyWorld();
    const load = vi.fn(async () => { throw GONE(); });
    const p = pageCode(load).catch((e) => e);
    await vi.advanceTimersByTimeAsync(5_000 * BUSY_ASKS);
    const e = await p;
    expect(e).toBeInstanceOf(CodeBusy);
    expect(e.message).toBe(BY_CODE[429]);
    expect(load).toHaveBeenCalledTimes(1 + BUSY_ASKS);
  });

  it("a very long wait named is not sat out; a 429 that names none is read as before", async () => {
    busyWorld("3600");
    const long = vi.fn(async () => { throw GONE(); });
    await expect(pageCode(long)).rejects.toBeInstanceOf(CodeBusy);
    expect(long).toHaveBeenCalledTimes(1);
    busyWorld(null);
    const none = vi.fn(async () => { throw GONE(); });
    await expect(pageCode(none)).rejects.toThrow(/dynamically imported/);
    expect(none).toHaveBeenCalledTimes(2);
  });

  it("the page says busy, not updated or dropped; Reload does not reload while busy, and does after", async () => {
    const w = busyWorld();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reload = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, reload } as Location);
    const Busy = lazy(() => Promise.reject(new CodeBusy()));
    render(<PageBoundary resetKey="a"><Suspense fallback={null}><Busy /></Suspense></PageBoundary>);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This page could not be loaded");
    expect(alert).toHaveTextContent(BY_CODE[429]);
    expect(alert).not.toHaveTextContent(/updated|connection dropped/);
    await userEvent.click(within(alert).getByRole("button", { name: "Reload" }));
    expect(await screen.findByText("The console is busy, so this page wasn’t reloaded. Try again in a minute.")).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
    w.busy = false;
    await userEvent.click(within(alert).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });
});
