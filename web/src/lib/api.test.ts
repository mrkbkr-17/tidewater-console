import { afterEach, describe, expect, it, vi } from "vitest";

// The app's one way to the server (src/lib/api.ts): answers, refusals, a dead connection, and the end of a sign-in.

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); vi.restoreAllMocks(); });

const answer = (status: number, body: string) => vi.fn(async () => new Response(body, { status }));

describe("api", () => {
  it("passes a success on, sends JSON for a post and a put with the session cookie", async () => {
    const { getJson, postJson, putJson } = await import("./api");
    const f = answer(200, '{"ok":true}');
    vi.stubGlobal("fetch", f);
    expect(await getJson("/api/v1/x")).toEqual({ ok: true });
    expect(await postJson("/api/v1/x", { a: 1 })).toEqual({ ok: true });
    expect(await putJson("/api/v1/x", { b: 2 })).toEqual({ ok: true });
    const [, post] = f.mock.calls[1] as unknown as [string, RequestInit];
    const [, put] = f.mock.calls[2] as unknown as [string, RequestInit];
    expect(post).toMatchObject({ method: "POST", credentials: "same-origin", body: '{"a":1}' });
    expect(put).toMatchObject({ method: "PUT", credentials: "same-origin", body: '{"b":2}' });
  });

  it("a refusal carries its words, fields and details; an answer that is not JSON reads plainly", async () => {
    const { getJson, ApiError } = await import("./api");
    vi.stubGlobal("fetch", answer(422, JSON.stringify({ error: "Fix the name.", fields: { name: "too long" }, details: "HTTP 422" })));
    const e = await getJson("/api/v1/x").catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ status: 422, message: "Fix the name.", fields: { name: "too long" }, details: "HTTP 422" });
    vi.stubGlobal("fetch", answer(502, "<html>Bad gateway</html>"));
    const e2 = await getJson("/api/v1/x").catch((x) => x);
    expect(e2).toMatchObject({ status: 502, message: "The console is not answering just now (it may be restarting). Try again in a minute.", fields: {}, details: "HTTP 502" });
  });

  it("no answer at all: one plain sentence, the browser's words under details", async () => {
    const { getJson, postJson, putJson, UNREACHABLE, UNREACHABLE_CHANGE } = await import("./api");
    const f = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", f);
    // A read is asked once more; a change never is, and never reads "try again": it may have arrived.
    for (const [call, message, asked] of [[() => getJson("/x"), UNREACHABLE, 2], [() => postJson("/x/plan", {}), UNREACHABLE, 1],
      [() => postJson("/x/apply", {}), UNREACHABLE_CHANGE, 1], [() => putJson("/x", {}), UNREACHABLE_CHANGE, 1]] as const) {
      f.mockClear();
      expect(await call().catch((x) => x)).toMatchObject({ status: 0, message, details: "Failed to fetch" });
      expect(f).toHaveBeenCalledTimes(asked);
    }
  });

  it("a read dropped once is asked again and nobody notices", async () => {
    const { getJson } = await import("./api");
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => { if (++n === 1) throw new TypeError("Failed to fetch"); return new Response('{"ok":true}'); }));
    expect(await getJson("/x")).toEqual({ ok: true });
    expect(n).toBe(2);
  });

  // The console's busy answer (429, Retry-After) names a wait.
  describe("after a busy answer", () => {
    const BUSY = "The console is busy. Try again in a minute.";
    const busy = (after?: string, body = JSON.stringify({ error: BUSY })) =>
      new Response(body, { status: 429, headers: after === undefined ? {} : { "Retry-After": after } });
    /** fetch that answers busy `times` times, then with the page. */
    const busyThen = (times: number, after?: string) => {
      const f = vi.fn(async () => (f.mock.calls.length <= times ? busy(after) : new Response('{"ok":true}')));
      vi.stubGlobal("fetch", f);
      return f;
    };
    const timers = () => { vi.useFakeTimers(); vi.spyOn(Math, "random").mockReturnValue(0); };
    afterEach(() => { vi.useRealTimers(); });

    it("a read waits as long as the console names, then asks again by itself and nobody notices", async () => {
      timers();
      const { getJson } = await import("./api");
      const f = busyThen(1, "5");
      const got = getJson("/api/v1/x");
      await vi.advanceTimersByTimeAsync(4_900);
      expect(f).toHaveBeenCalledTimes(1);          // not before the wait is over
      await vi.advanceTimersByTimeAsync(100);
      expect(await got).toEqual({ ok: true });
      expect(f).toHaveBeenCalledTimes(2);
    });

    it("reads refused together do not all come back in the same moment", async () => {
      timers();
      vi.spyOn(Math, "random").mockReturnValue(0.5);
      const { getJson, BUSY_SPREAD_MS } = await import("./api");
      const f = busyThen(1, "5");
      const got = getJson("/api/v1/x");
      await vi.advanceTimersByTimeAsync(5_000 + BUSY_SPREAD_MS / 2 - 1);
      expect(f).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(await got).toEqual({ ok: true });
    });

    it("still busy after three more tries: the busy words reach the page, with the wait", async () => {
      timers();
      const { getJson, BUSY_ASKS } = await import("./api");
      const f = busyThen(99, "5");
      const got = getJson("/api/v1/x").catch((x) => x);
      await vi.advanceTimersByTimeAsync(5_000 * BUSY_ASKS);
      expect(await got).toMatchObject({ status: 429, message: BUSY, after: 5 });
      expect(f).toHaveBeenCalledTimes(1 + BUSY_ASKS);
    });

    it("a 429 that names no wait, a date, or a very long one is not asked again", async () => {
      timers();
      const { getJson } = await import("./api");
      for (const after of [undefined, "Wed, 23 Dec 2026 07:28:00 GMT", "soon", "-5", "3600"]) {
        const f = busyThen(99, after);
        expect(await getJson("/api/v1/x").catch((x) => x)).toMatchObject({ status: 429, message: BUSY });
        expect(f).toHaveBeenCalledTimes(1);
      }
      // Something in front of the console: its words by the code, and the same rule.
      vi.stubGlobal("fetch", vi.fn(async () => busy(undefined, "Too Many Requests")));
      expect(await getJson("/api/v1/x").catch((x) => x)).toMatchObject({ status: 429, message: BUSY, details: "HTTP 429" });
    });

    it("a wait of 0 seconds is still a second, so a busy console is not asked in a loop", async () => {
      timers();
      const { getJson } = await import("./api");
      const f = busyThen(1, "0");
      const got = getJson("/api/v1/x");
      await vi.advanceTimersByTimeAsync(999);
      expect(f).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(await got).toEqual({ ok: true });
    });

    it("a page left during the wait is not asked for again", async () => {
      timers();
      const { getJson } = await import("./api");
      const f = busyThen(1, "5");
      const left = new AbortController();
      const got = getJson("/api/v1/x", left.signal).catch((x) => x);
      await vi.advanceTimersByTimeAsync(1_000);
      left.abort();
      expect(await got).toMatchObject({ status: 429 });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(f).toHaveBeenCalledTimes(1);
    });

    it("a change is never sent again by itself: it says busy at once", async () => {
      timers();
      const { postJson, putJson } = await import("./api");
      const f = busyThen(99, "5");
      expect(await postJson("/api/v1/x", { a: 1 }).catch((x) => x)).toMatchObject({ status: 429, message: BUSY, after: 5 });
      expect(await putJson("/api/v1/x", { a: 1 }).catch((x) => x)).toMatchObject({ status: 429, message: BUSY });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(f).toHaveBeenCalledTimes(2);
    });
  });

  it("a 401 outside tests sends the person to sign in once, back to the same page", async () => {
    vi.stubEnv("MODE", "production");
    const { getJson } = await import("./api");
    const go = vi.spyOn(window.location, "assign").mockImplementation(() => {});
    window.history.pushState({}, "", "/app/settings/tags?x=1#top");
    vi.stubGlobal("fetch", answer(401, '{"error":"Sign in again."}'));
    await getJson("/api/v1/me").catch(() => undefined);
    await getJson("/api/v1/me").catch(() => undefined);
    expect(go).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith("/signin/start?next=" + encodeURIComponent("/app/settings/tags?x=1#top"));
  });

  it("a 401 on the sign-in page itself, or in tests, does not loop", async () => {
    const go = vi.spyOn(window.location, "assign").mockImplementation(() => {});
    vi.stubGlobal("fetch", answer(401, "{}"));
    let api = await import("./api");
    await api.getJson("/api/v1/me").catch(() => undefined);
    vi.resetModules();
    vi.stubEnv("MODE", "production");
    window.history.pushState({}, "", "/signin/start");
    api = await import("./api");
    await api.getJson("/api/v1/me").catch(() => undefined);
    expect(go).not.toHaveBeenCalled();
    window.history.pushState({}, "", "/app/");
  });
});
