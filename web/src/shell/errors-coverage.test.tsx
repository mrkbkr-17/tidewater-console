import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { lazy, Suspense } from "react";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { ApiError, BY_CODE, CHANGE_SECONDS, FAILED, getJson, postJson, putJson, READ_SECONDS, SLOW_CHANGE, SLOW_READ,
  UNREACHABLE, UNREADABLE } from "@/lib/api";
import { notLoaded, PageBoundary } from "./ErrorBoundary";

// Error pages and plain failure messages in the browser, with a made-up
// tool (Gauge): the console or a proxy in front of it answering what is not the console's JSON, answers that never
// come, a page of an older build, a page that breaks, an address that is not a page, and a tool that is down.

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.pushState({}, "", "/app/"); });

const raw = (body: string, status: number, type = "text/html") => vi.fn(async () => new Response(body, { status, headers: { "Content-Type": type } }));
const fail = (p: Promise<unknown>) => p.then(() => { throw new Error("it worked"); }, (e) => e as ApiError);

const EMPTY = { "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };
const GAUGE = { id: "gauge", name: "Gauge", answering: false, section: { label: "Gauge" }, request_types: [],
  tabs: [{ key: "tank", label: "Tank", kind: "summary", source: "/v1/pages/tank" },
    { key: "chat", label: "Chat", kind: "chat", source: "/v1/pages/chat" }] };
const WITH_GAUGE = { ...EMPTY, "/api/v1/plugins": { plugins: [GAUGE] } };
/** It answered a moment ago, so its page says what went wrong; one known to be down has a card of its own on its overview (home/tool-needs.test.tsx). */
const GAUGE_UP = { ...EMPTY, "/api/v1/plugins": { plugins: [{ ...GAUGE, answering: true }] } };

/** mockApi's answers, with some addresses answered by a raw Response (an HTML page, nothing, a hang). */
function withRaw(raws: Record<string, (init?: RequestInit) => Promise<Response>>) {
  const base = globalThis.fetch;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => (raws[url] ? raws[url](init) : base(url, init))));
}

/** A fetch that never answers until the page gives up (it honours the abort, as a browser does). */
const never = (init?: RequestInit) => new Promise<Response>((_, reject) => {
  init?.signal?.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
});

describe("answers that are not the console's own words", () => {
  it.each([[502, "<html><h1>502 Bad Gateway</h1></html>"], [503, "Service Unavailable"], [504, "<html>Gateway Time-out</html>"],
    [404, "<html>Not Found</html>"], [413, "<html>Request Entity Too Large</html>"], [429, "Too Many Requests"],
    [403, "<html>Forbidden</html>"]])("a proxy's %i page reads in plain words by its code, the code under Details", async (status, body) => {
    vi.stubGlobal("fetch", raw(body, status));
    const e = await fail(getJson("/api/v1/x"));
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ status, message: BY_CODE[status], details: `HTTP ${status}`, fields: {} });
    expect(e.message).not.toMatch(/<|Gateway|Entity/);
  });

  it.each([500, 418, 507, 400])("any other code (%i) with no words of its own: one plain sentence", async (status) => {
    vi.stubGlobal("fetch", raw("Internal Server Error", status, "text/plain"));
    expect(await fail(getJson("/x"))).toMatchObject({ status, message: FAILED, details: `HTTP ${status}` });
  });

  it("JSON with no words of the console's own (FastAPI's detail, blank, a list, a number) reads by code", async () => {
    for (const body of ['{"detail":"Not Found"}', '{"error":"   "}', '{"error":["x"]}', "[1,2]", "7", "null", '{"error":42}']) {
      vi.stubGlobal("fetch", raw(body, 404, "application/json"));
      expect(await fail(getJson("/x"))).toMatchObject({ status: 404, message: BY_CODE[404], details: "HTTP 404" });
    }
  });

  it("the console's own words keep their fields and details; odd fields are dropped", async () => {
    vi.stubGlobal("fetch", raw('{"error":"Gauge: it did not answer","fields":["x"]}', 502, "application/json"));
    expect(await fail(getJson("/x"))).toMatchObject({ message: "Gauge: it did not answer", fields: {}, details: undefined });
    vi.stubGlobal("fetch", raw('{"error":"Fix it.","fields":{"name":"too long"},"details":"HTTP 422"}', 422, "application/json"));
    expect(await fail(postJson("/x", {}))).toMatchObject({ message: "Fix it.", fields: { name: "too long" }, details: "HTTP 422" });
  });

  it("a success the page cannot read is never taken as done", async () => {
    vi.stubGlobal("fetch", raw("<html>Sign in to the network</html>", 200));
    expect(await fail(getJson("/x"))).toMatchObject({ status: 200, message: UNREADABLE, details: "HTTP 200, not JSON" });
    vi.stubGlobal("fetch", raw("", 200));
    expect(await fail(postJson("/x", {}))).toMatchObject({ message: UNREADABLE, details: "HTTP 200, no answer" });
    vi.stubGlobal("fetch", raw('{"ok": tru', 200, "application/json"));
    expect(await fail(putJson("/x", {}))).toMatchObject({ message: UNREADABLE });
  });

  it("an answer cut off part-way reads as could not reach", async () => {
    const broken = { ok: true, status: 200, text: async () => { throw new TypeError("network error"); } } as unknown as Response;
    vi.stubGlobal("fetch", vi.fn(async () => broken));
    expect(await fail(getJson("/x"))).toMatchObject({ status: 0, message: UNREACHABLE, details: "network error" });
  });

  it("a failure with no message of its own still says could not reach", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw "odd"; }));
    expect(await fail(getJson("/x"))).toMatchObject({ status: 0, message: UNREACHABLE, details: undefined });
  });
});

describe("answers that never come", () => {
  it("a read gives up after its deadline with plain words", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn((_: string, init?: RequestInit) => never(init)));
    const p = fail(getJson("/api/v1/plugins"));
    await vi.advanceTimersByTimeAsync(READ_SECONDS * 1000 - 1);
    let done = false;
    void p.then(() => { done = true; });
    await Promise.resolve();
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toMatchObject({ status: 0, message: SLOW_READ, details: `No answer in ${READ_SECONDS} seconds` });
  });

  it("a change waits longer, and then says it may still go through", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn((_: string, init?: RequestInit) => never(init)));
    for (const go of [() => postJson("/api/v1/plugins/gauge/apply", {}), () => putJson("/api/v1/plugins/gauge/settings", {})]) {
      const p = fail(go());
      await vi.advanceTimersByTimeAsync(READ_SECONDS * 1000 + 1);
      let done = false;
      void p.then(() => { done = true; });
      await Promise.resolve();
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(CHANGE_SECONDS * 1000);
      expect(await p).toMatchObject({ status: 0, message: SLOW_CHANGE });
    }
  });

  it("a body that stops arriving at the deadline is too slow, not unreadable", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async (_: string, init?: RequestInit) => ({
      ok: true, status: 200, text: () => never(init) } as unknown as Response)));
    const p = fail(getJson("/x"));
    await vi.advanceTimersByTimeAsync(READ_SECONDS * 1000);
    expect(await p).toMatchObject({ message: SLOW_READ });
  });

  it("an answer in time clears the deadline (nothing fires later)", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", raw('{"ok":true}', 200, "application/json"));
    expect(await getJson("/x")).toEqual({ ok: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("the call carries an abort signal and the session cookie", async () => {
    const f = raw("{}", 200, "application/json");
    vi.stubGlobal("fetch", f);
    await getJson("/x");
    const [, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.credentials).toBe("same-origin");
  });
});

describe("the frame when who is signed in cannot be read", () => {
  it("a proxy's 502 page says the console is not answering, with Details and Reload", async () => {
    mockApi(EMPTY);
    withRaw({ "/api/v1/me": async () => new Response("<html>502 Bad Gateway</html>", { status: 502 }) });
    const reload = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, reload, pathname: "/app/", search: "", hash: "" } as Location);
    openAt("/");
    expect(await screen.findByText(BY_CODE[502])).toBeInTheDocument();
    expect(screen.getByTestId("problem-details")).toHaveTextContent("HTTP 502");
    expect(screen.queryByText(/could not reach/)).toBeNull();
    // A reload now would put the browser's error page here.
    await userEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(await screen.findByText(/this page wasn’t reloaded/)).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
    withRaw({ "/api/v1/me": async () => new Response(JSON.stringify(ADMIN_ME), { status: 200 }) });
    await userEvent.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it("no answer at all still says could not reach", async () => {
    mockApi(EMPTY);
    withRaw({ "/api/v1/me": async () => { throw new TypeError("Failed to fetch"); } });
    openAt("/");
    expect(await screen.findByText("The console could not reach its server. This page opens by itself once it answers.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});

describe("pages that cannot be shown", () => {
  it("an address that is not a page says Not here, with a way home, inside the working frame", async () => {
    mockApi(WITH_GAUGE);
    openAt("/no/such/page");
    expect(await screen.findByRole("heading", { name: "Not here" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go home" })).toHaveAttribute("href", "/app/");
    expect(await screen.findAllByRole("link", { name: /Gauge/ })).not.toHaveLength(0);
  });

  it("a page of an older build says to reload, not that it is broken", async () => {
    const Gone = lazy(() => Promise.reject(new TypeError("Failed to fetch dynamically imported module: /app/assets/Tags-old.js")));
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<PageBoundary resetKey="a"><Suspense fallback={null}><Gone /></Suspense></PageBoundary>);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This page could not be loaded");
    expect(alert).toHaveTextContent("Reload to get the current version");
    expect(within(alert).getByRole("button", { name: "Reload" })).toBeInTheDocument();
  });

  it("a setup page outside the frame whose code does not come says so too, not a blank window", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.doMock("@/pages/sign-in/Choose", () => { throw new TypeError("Failed to fetch dynamically imported module: /app/assets/Choose-old.js"); });
    try {
      mockApi(EMPTY);
      openAt("/sign-in/choose");
      expect(await screen.findByRole("alert")).toHaveTextContent(/This page (could not be loaded|didn’t open)/);
      expect(screen.getByRole("button", { name: /Reload|Try again/ })).toBeInTheDocument();
    } finally { vi.doUnmock("@/pages/sign-in/Choose"); }
  });

  it("a page that breaks while drawing says so, offers Try again, and clears on another page", async () => {
    const Boom = () => { throw new Error("x is undefined"); };
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockApi(EMPTY);
    const reload = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, reload } as Location);
    const { rerender } = render(<PageBoundary resetKey="a"><Boom /></PageBoundary>);
    expect(await screen.findByText("This page didn’t open")).toBeInTheDocument();
    expect(screen.queryByText(/x is undefined/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    rerender(<PageBoundary resetKey="a"><p>still broken</p></PageBoundary>);
    expect(screen.getByText("This page didn’t open")).toBeInTheDocument();
    rerender(<PageBoundary resetKey="b"><p>Another page</p></PageBoundary>);
    expect(screen.getByText("Another page")).toBeInTheDocument();
  });

  it.each([
    [new TypeError("Failed to fetch dynamically imported module: x.js"), true],
    [new TypeError("Importing a module script failed."), true],
    [new Error("error loading dynamically imported module"), true],
    [Object.assign(new Error("Loading chunk 3 failed"), { name: "ChunkLoadError" }), true],
    [new Error("Unable to preload CSS for /app/assets/x.css"), true],
    [new TypeError("x is undefined"), false], ["a word", false], [null, false], [{ name: 3, message: {} }, false],
  ])("a page's code not loaded is told apart (%s)", (error, want) => {
    expect(notLoaded(error)).toBe(want);
  });
});

describe("a made-up tool that goes down", () => {
  it("its page names it in plain words; the tool's words and codes stay under Details", async () => {
    mockApi({ ...GAUGE_UP, "/api/v1/plugins/gauge/pages/tank": () => ({ status: 502, body: { error: "Gauge: it did not answer" } }) });
    openAt("/p/gauge/tank");
    const alert = await within(screen.getByRole("main")).findByRole("alert");
    expect(alert).toHaveTextContent("Gauge: it did not answer");
  });

  it("a proxy's timeout page in front of the console reads by its code on the tool's page", async () => {
    mockApi(GAUGE_UP);
    withRaw({ "/api/v1/plugins/gauge/pages/tank": async () => new Response("<html>504 Gateway Time-out</html>", { status: 504 }) });
    openAt("/p/gauge/tank");
    const alert = await within(screen.getByRole("main")).findByRole("alert");
    expect(alert).toHaveTextContent(BY_CODE[504]);
    expect(alert).not.toHaveTextContent("Gateway");
  });

  it("a chat send that fails keeps the typed words and reads the chat again", async () => {
    let reads = 0;
    const calls = mockApi({ ...WITH_GAUGE,
      "/api/v1/plugins/gauge/pages/chat": () => { reads += 1; return { body: { kind: "chat", title: "Chat", lines: [], cards: [] } }; },
      "POST /api/v1/plugins/gauge/chat/chat": () => ({ status: 502, body: { error: "Gauge sent a reply the console cannot read; look at the chat before you send again." } }) });
    openAt("/p/gauge/chat");
    const box = await screen.findByRole("textbox", { name: /message/i });
    await userEvent.type(box, "How full is the made-up tank?");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText(/look at the chat before you send again/)).toBeInTheDocument();
    expect(box).toHaveValue("How full is the made-up tank?");
    await waitFor(() => expect(reads).toBeGreaterThan(1));
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });
});

void act; void ADMIN_ME;
