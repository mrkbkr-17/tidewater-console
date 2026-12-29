import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { lazy, Suspense, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi } from "@/components/blocks/ops-testkit";
import { postJson, putPiece } from "@/lib/api";
import { forgetDrafts, keepDraft } from "@/lib/drafts";
import { pageCode } from "@/lib/page-code";
import { TRIES } from "@/lib/reload-once";
import { addUploads, forgetUploads } from "@/lib/uploads";
import { PageBoundary } from "./ErrorBoundary";
import { ToastProvider, useToast } from "./toast";

// A page whose code did not load reloads the window once by itself, and only when nothing is lost with it. In a real browser, with
// a file really dropped: web/e2e/tests/slow-network.spec.ts.

const WORDS = "This page could not be loaded";
const DROPPED = () => Promise.reject(new TypeError("Failed to fetch dynamically imported module"));
const reload = vi.fn();
let client: QueryClient;

beforeEach(() => {
  sessionStorage.clear();
  mockApi({});
  reload.mockReset();
  client = new QueryClient();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, reload } as Location);
});
afterEach(() => { cleanup(); forgetUploads(); forgetDrafts(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); });

/** The window as it is after a load: a page opened in it, beside whatever else is on the screen. */
function opens(page: string, load: () => Promise<unknown> = DROPPED, beside: ReactNode = null) {
  cleanup();
  const Page = lazy(() => pageCode(load, page).then(() => ({ default: () => <p>{page} is open</p> })));
  render(<QueryClientProvider client={client}><ToastProvider>{beside}<PageBoundary resetKey={page}><Suspense fallback={null}><Page /></Suspense></PageBoundary></ToastProvider></QueryClientProvider>);
}
const well = async (page: string) => { opens(page, async () => 1); await screen.findByText(page + " is open"); };
const reloads = async (page: string) => { const n = reload.mock.calls.length; opens(page); await waitFor(() => expect(reload).toHaveBeenCalledTimes(n + 1)); expect(screen.queryByText(WORDS)).toBeNull(); };
const says = async (page: string, beside?: ReactNode, load?: () => Promise<unknown>) => {
  const n = reload.mock.calls.length;
  opens(page, load, beside);
  expect(await screen.findByText(WORDS)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
  expect(reload).toHaveBeenCalledTimes(n);
};

describe("one reload by itself, never a loop", () => {
  it("reloads once; still failing after it, the page says so", async () => {
    await reloads("Costs");
    await says("Costs");
    await says("Costs");
  });

  it("two pages that fail do not take turns, also with a good page in between", async () => {
    await reloads("Costs");
    await says("Tags");
    await says("Costs");
    await well("Home");
    await reloads("Tags");
    await says("Costs");
    await says("Tags");
    await well("Home");
    await says("Tags");
    await says("Costs");
  });

  it("a page that has opened well since may use its one try again", async () => {
    await reloads("Costs");
    await well("Costs");
    await reloads("Costs");
    await says("Costs");
  });

  it.each(["{not json", "null", "[]", '{"tried":1,"well":true}'])("a memory that can't be read (%s): no reload", async (kept) => {
    sessionStorage.setItem(TRIES, kept);
    await says("Costs");
    await well("Home");
    await says("Costs");
  });

  it.each(["getItem", "setItem"] as const)("the browser refuses %s: no reload", async (what) => {
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => {}, [what]: () => { throw new DOMException("no", "SecurityError"); } });
    await says("Costs");
  });

  it("a memory that keeps nothing: no reload", async () => {
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => {} });
    await says("Costs");
  });

  it("a browser that does not reload: the words come after a while", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await reloads("Costs");
    await act(() => vi.advanceTimersByTimeAsync(11_000));
    expect(screen.getByText(WORDS)).toBeInTheDocument();
  });
});

describe("only for code that did not load, with the console there", () => {
  it("another error in a page, or in its code: no reload", async () => {
    const n = "This page didn’t open";
    opens("Costs", async () => { throw new TypeError("x is undefined"); });
    expect(await screen.findByText(n)).toBeInTheDocument();
    cleanup();
    const Boom = () => { throw new TypeError("Failed to fetch dynamically imported module"); };
    render(<QueryClientProvider client={client}><PageBoundary><Boom /></PageBoundary></QueryClientProvider>);
    expect(await screen.findByText(WORDS)).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });

  it.each([["is away", () => Promise.reject(new TypeError("Failed to fetch"))], ["has nobody signed in", async () => new Response("{}", { status: 401 })],
    ["fails", async () => new Response("{}", { status: 500 })]] as const)("the console %s by then: no reload", async (_, me) => {
    // There for the second try of the code, no more when it is asked before the reload.
    let asked = 0;
    vi.stubGlobal("fetch", vi.fn(() => (++asked <= 2 ? Promise.resolve(new Response(JSON.stringify(ADMIN_ME))) : me())));
    await says("Costs");
    expect(asked).toBe(3);
  });
});

describe("never when something would be lost", () => {
  it.each<[string, ReactNode]>([
    ["a word in a box", <input defaultValue="west" />], ["a word in a large box", <textarea defaultValue="west" />],
    ["a tick box", <input type="checkbox" />], ["a choice", <select><option>a</option></select>], ["a file box", <input type="file" />],
    ["a switch", <button role="switch" aria-checked="false" />], ["text typed in the page", <div contentEditable suppressContentEditableWarning>west</div>],
    ["an open window", <div role="dialog" aria-label="A form" />], ["an open window with an empty box", <div role="dialog" aria-label="A form"><input /></div>],
  ])("%s on the screen", async (_, beside) => { await says("Costs", beside); });

  it("an empty box, and a choice that is in use at once, hold nothing back", async () => {
    opens("Costs", DROPPED, <><input type="search" /><textarea /><select data-at-once><option>a</option></select></>);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it("typed on a page left since", async () => {
    keepDraft("bucket", { name: "west" });
    await says("Costs");
  });

  it("typed while the console was asked", async () => {
    let answer = (_: Response) => {}, asked = 0;
    vi.stubGlobal("fetch", vi.fn(() => (++asked <= 2 ? Promise.resolve(new Response(JSON.stringify(ADMIN_ME))) : new Promise<Response>((go) => { answer = go; }))));
    opens("Costs");
    await waitFor(() => expect(asked).toBe(3));
    keepDraft("bucket", { name: "west" });
    answer(new Response(JSON.stringify(ADMIN_ME)));
    expect(await screen.findByText(WORDS)).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });

  it.each<[string, () => Promise<unknown>]>([
    ["a change", () => postJson("/api/v1/plugins/ec2/apply", {})], ["a plan", () => postJson("/api/v1/plugins/ec2/plan", {})],
    ["a piece of a file", () => putPiece("/api/v1/plugins/s3/part", new Blob(["x"]), undefined, new AbortController().signal)],
  ])("%s on its way; with its answer there, it may", async (_, send) => {
    let answer = (_r: Response) => {};
    const well = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => (init?.method ? new Promise<Response>((go) => { answer = go; }) : well(url, init))));
    const sent = send();
    await says("Costs");
    answer(new Response("{}"));
    await sent;
    await reloads("Costs");
  });

  it("an upload that waits for an answer, or that failed and can be sent again", async () => {
    addUploads([new File(["x"], "a.txt")], { plugin: "s3", bucket: "b", prefix: "", done: () => {},
      calls: { max_bytes: 0, start: "/v1/a", part: "/v1/b", finish: "/v1/c", stop: "/v1/d" } as never });
    await says("Costs");
  });

  it("a step that is followed on the screen; a look that goes on all the time is none", async () => {
    const Follows = ({ on, every }: { on: string[]; every: number }) => { useQuery({ queryKey: on, queryFn: () => 1, refetchInterval: every }); return null; };
    await says("Costs", <Follows on={["install"]} every={2_000} />);
    await says("Costs", <Follows on={["row"]} every={15_000} />);
    opens("Costs", DROPPED, <><Follows on={["me"]} every={5_000} /><Follows on={["plugins", "now"]} every={30_000} /></>);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it("a message that a change was refused, or that offers Undo", async () => {
    const Tells = ({ undo }: { undo: boolean }) => {
      const toast = useToast();
      return <button type="button" onClick={() => (undo ? toast("Saved.", "ok", { undo: () => 1 }) : toast("Not saved.", "crit"))}>tell</button>;
    };
    for (const undo of [true, false]) {
      let go = (_: unknown) => {};
      const late = new Promise((r) => { go = r; });
      opens("Costs", () => late.then(DROPPED), <Tells undo={undo} />);
      act(() => screen.getByText("tell").click());
      go(1);
      expect(await screen.findByText(WORDS)).toBeInTheDocument();
    }
    expect(reload).not.toHaveBeenCalled();
  });

  it("outside the console's own frame, with no client to ask: no reload", async () => {
    const Page = lazy(() => pageCode(DROPPED, "Costs").then(() => ({ default: () => null })));
    render(<PageBoundary><Suspense fallback={null}><Page /></Suspense></PageBoundary>);
    expect(await screen.findByText(WORDS)).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });
});
