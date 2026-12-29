import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, freshPage, UNREACHABLE } from "./api";
import { ALONE, getTogether, LONGEST, MOST } from "./together";

// Pages of many tools at once: two reads go alone, the rest share a request.

const path = (n: number, more = "") => `/api/v1/plugins/yard-${n}/pages/overview${more}`;
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
type Feed = { asks: string[]; line: (n: number, body: unknown, status?: number) => void; raw: (text: string) => void; end: () => void; fail: () => void; signal?: AbortSignal | null };
let feeds: Feed[], alone: { url: string; signal?: AbortSignal | null; answer: (r: Response) => void }[], refuse: Response | null;

beforeEach(() => {
  freshPage();
  feeds = []; alone = []; refuse = null;
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => new Promise<Response>((done, failed) => {
    init.signal?.addEventListener("abort", () => failed(new DOMException("aborted", "AbortError")));
    if (init.signal?.aborted) return failed(new DOMException("aborted", "AbortError"));
    if (!url.startsWith("/api/v1/plugins/pages?")) { alone.push({ url, signal: init.signal, answer: done }); return; }
    if (refuse) return done(refuse);
    let out!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (c) => { out = c; } });
    const raw = (text: string) => out.enqueue(new TextEncoder().encode(text));
    feeds.push({ asks: new URLSearchParams(url.split("pages?")[1]).getAll("ask"), raw, signal: init.signal,
      line: (n, b, status = 200) => raw(JSON.stringify({ n, status, body: b }) + "\n"), end: () => out.close(), fail: () => out.error(new Error("gone")) });
    done(new Response(body));
  })));
});
// Every read ends before the next test: the two places for reads of their own are the module's.
afterEach(() => { vi.unstubAllGlobals(); });

const start = (count: number, signal?: AbortSignal) => {
  const reads = Array.from({ length: count }, (_, n) => getTogether<unknown>(path(n), signal));
  reads.forEach((r) => r.catch(() => {}));
  return reads;
};
const finishAlone = () => alone.splice(0).forEach((a) => a.answer(json({ alone: a.url })));
const batch = async (n = 1) => { await vi.waitFor(() => expect(feeds).toHaveLength(n)); return feeds[n - 1]; };

describe("reading many tools together", () => {
  it("two go alone; the rest share one request and each comes as soon as its line does", async () => {
    const reads = start(6);
    const f = await batch();
    expect(alone.map((a) => a.url)).toEqual([path(0), path(1)]);
    expect(f.asks).toEqual([2, 3, 4, 5].map((n) => path(n).slice("/api/v1/plugins/".length)));
    f.line(2, { got: 4 });
    expect(await reads[4]).toEqual({ got: 4 });            // before the two alone, and before the others
    f.raw('{"n":0,"status":200,"bo'); f.raw('dy":{"got":"é"}}\n');   // a line in two pieces
    expect(await reads[2]).toEqual({ got: "é" });
    f.line(1, { error: "Yard 3: it took too long to answer" }, 502);
    await expect(reads[3]).rejects.toMatchObject({ status: 502, message: "Yard 3: it took too long to answer" });
    f.line(3, { got: 5 }); f.end();
    finishAlone();
    await Promise.all([reads[0], reads[1], reads[5]]);
    expect(alone).toHaveLength(0);
  });

  it("what one request does not bring is asked for alone: a dropped line, an older console, a missing page", async () => {
    const reads = start(5);
    const f = await batch();
    f.line(0, { got: 2 });
    await reads[2];
    f.fail();
    await vi.waitFor(() => expect(alone).toHaveLength(4));
    finishAlone();
    expect(await reads[4]).toEqual({ alone: path(4) });
    await Promise.all(reads);

    refuse = json({ error: "not found" }, 404);
    const again = start(4);
    await vi.waitFor(() => expect(alone).toHaveLength(4));
    finishAlone();
    expect(await again[3]).toEqual({ alone: path(3) });
    await Promise.all(again);
  });

  it("a single read beside two is asked for on its own address", async () => {
    const reads = start(ALONE + 1);
    await vi.waitFor(() => expect(alone).toHaveLength(ALONE + 1));
    finishAlone();
    await Promise.all(reads);
    expect(feeds).toHaveLength(0);
  });

  it("no request asks for more than its share, or by too long an address", async () => {
    const reads = start(ALONE + MOST + 3);
    await batch(2);
    expect(feeds.map((f) => f.asks.length)).toEqual([MOST, 3]);
    feeds.forEach((f) => { f.asks.forEach((_, n) => f.line(n, {})); f.end(); });
    finishAlone();
    await Promise.all(reads);

    const long = Array.from({ length: 40 }, (_, n) => getTogether(path(n, "?q=" + "x".repeat(300))));
    await vi.waitFor(() => expect(feeds.slice(2).reduce((n, f) => n + f.asks.length, 0)).toBe(38));
    const urls = vi.mocked(fetch).mock.calls.map((c) => String(c[0])).filter((u) => u.includes("pages?ask"));
    expect(Math.max(...urls.map((u) => u.length))).toBeLessThan(LONGEST + 100);
    feeds.slice(2).forEach((f) => { f.asks.forEach((_, n) => f.line(n, {})); f.end(); });
    finishAlone();
    await Promise.all(long);
  });

  it("leaving the page gives up its requests, and frees the places for reads of their own", async () => {
    const left = new AbortController();
    const reads = start(5, left.signal);
    const f = await batch();
    const lone = alone.splice(0);
    left.abort();
    for (const r of reads) await expect(r).rejects.not.toBeInstanceOf(ApiError);   // not a failure to show
    expect(f.signal!.aborted).toBe(true);
    expect(lone.every((a) => a.signal!.aborted)).toBe(true);
    const next = getTogether(path(9));
    await vi.waitFor(() => expect(alone.map((a) => a.url)).toEqual([path(9)]));
    finishAlone();
    await next;
  });

  it("no line at all: the usual words", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    for (const r of start(4)) await expect(r).rejects.toMatchObject({ message: UNREACHABLE });
  });
});
