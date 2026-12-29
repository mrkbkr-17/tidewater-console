import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { freshPage, getFile, getJson, goOn, NOT_SENT, postJson, signInHasEnded, whoIsIn } from "@/lib/api";
import { SIGN_IN_TAB, SignInPrompt } from "./SignInPrompt";

// A sign-in that ends on a page in use: one prompt, nothing typed is lost, reads
// go on after the next sign-in, changes are never sent again by themselves. Made-up people; the server is a stand-in.

const RULES = { file: "tags.toml", exists: true, base: "b1", problem: null, rules: [{ key: "Owner", rule: "required", values: [], help: "Who" }] };
const EMPTY = { "/api/v1/plugins": { plugins: [] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };
const NO = { status: 401, body: { error: "Sign in first." } };

let signedIn = true;
let who = ADMIN_ME;
const behind = (body: unknown) => () => (signedIn ? { body } : NO);
const world = (more: Record<string, unknown> = {}) => mockApi({
  ...Object.fromEntries(Object.entries(EMPTY).map(([k, v]) => [k, behind(v)])),
  "/api/v1/me": () => (signedIn ? { body: who } : NO), "/api/v1/settings/tags": behind(RULES), "/api/v1/x": behind({ ok: 1 }), ...more });
const back = () => act(async () => { window.dispatchEvent(new Event("focus")); });

beforeEach(() => { signedIn = true; who = ADMIN_ME; });
afterEach(() => { act(() => freshPage()); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.cookie = "tw_signed_out=; max-age=0; path=/"; });

describe("requests when the sign-in ends", () => {
  it("a read waits, and is asked again after the next sign-in", async () => {
    const calls = world();
    await getJson("/api/v1/x");
    signedIn = false;
    const read = getJson("/api/v1/x");
    await waitFor(() => expect(signInHasEnded()).toBe(true));
    signedIn = true;
    goOn();
    expect(await read).toEqual({ ok: 1 });
    expect(signInHasEnded()).toBe(false);
    expect(calls.filter((c) => c.url === "/api/v1/x")).toHaveLength(3);
  });

  it("a file waits as a read does, and comes after the next sign-in", async () => {
    world();
    await getJson("/api/v1/x");
    signedIn = false;
    const file = getFile("/api/v1/x").catch((e) => e);
    await waitFor(() => expect(signInHasEnded()).toBe(true));
    signedIn = true;
    goOn();
    expect(await file).toHaveProperty("size", JSON.stringify({ ok: 1 }).length);
  });

  it("a change is sent once only, and says it was not sent after the next sign-in", async () => {
    const calls = world({ "POST /api/v1/x": () => NO });
    await getJson("/api/v1/x");
    const change = postJson("/api/v1/x", { a: 1 }).catch((e) => e);
    await waitFor(() => expect(signInHasEnded()).toBe(true));
    goOn();
    expect(await change).toMatchObject({ status: 401, message: NOT_SENT });
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("a late 401 to a read from before the new sign-in does not ask again", async () => {
    world();
    await getJson("/api/v1/x");
    const answers: ((r: Response) => void)[] = [];
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => { answers.push(r); })));
    const first = getJson("/api/v1/x");
    const second = getJson("/api/v1/x");
    answers[0](new Response("{}", { status: 401 }));
    await waitFor(() => expect(signInHasEnded()).toBe(true));
    goOn();
    answers[1](new Response("{}", { status: 401 }));
    await waitFor(() => expect(answers).toHaveLength(4));
    expect(signInHasEnded()).toBe(false);
    answers[2](new Response('{"n":1}'));
    answers[3](new Response('{"n":2}'));
    expect([await first, await second]).toEqual([{ n: 1 }, { n: 2 }]);
  });

  it("who is signed in: nobody while the console refuses or answers garbage, not known while it is out of reach", async () => {
    world();
    expect(await whoIsIn()).toBe("robin");
    const drop = async () => { throw new TypeError("Failed to fetch"); };
    for (const [f, is] of [[async () => new Response("{}", { status: 401 }), null], [async () => new Response("null"), null],
      [async () => new Response("{}", { status: 502 }), undefined], [drop, undefined], [async () => new Response("<html>"), undefined]] as const) {
      vi.stubGlobal("fetch", vi.fn(f));
      expect(await whoIsIn()).toBe(is);
    }
  });
});

describe("the prompt", () => {
  it("mid-form: one prompt over the form, the words typed are kept, and the save works after signing in", async () => {
    const calls = world({ "PUT /api/v1/settings/tags": () => (signedIn ? { body: RULES } : NO) });
    openAt("/settings/tags");
    await userEvent.click(await screen.findByRole("button", { name: "Add a tag" }));
    await userEvent.type(screen.getByLabelText(/^Name/), "team");
    signedIn = false;
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Your sign-in has ended")).toBeInTheDocument();
    expect(screen.getAllByText(/sign-in has ended/)).toHaveLength(1);
    const link = screen.getByRole("link", { name: "Sign in again" });
    expect(link).toHaveAttribute("href", SIGN_IN_TAB);
    expect(link).toHaveAttribute("target", "_blank");
    await userEvent.keyboard("{Escape}");
    expect(screen.getByTestId("sign-in-prompt")).toBeInTheDocument();
    await back();
    expect(screen.getByTestId("sign-in-prompt")).toBeInTheDocument();

    signedIn = true;
    await back();
    await waitFor(() => expect(screen.queryByTestId("sign-in-prompt")).toBeNull());
    expect(screen.getByLabelText(/^Name/)).toHaveValue("team");
    expect(await screen.findByText(NOT_SENT)).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PUT")).toHaveLength(2));
  });

  it("says so while the console cannot be reached, and goes on by itself once it can", async () => {
    world();
    render(<SignInPrompt person="robin" bare={false} />);
    await getJson("/api/v1/x");
    signedIn = false;
    void getJson("/api/v1/x");
    await screen.findByTestId("sign-in-prompt");
    const well = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await act(async () => { window.dispatchEvent(new Event("offline")); });
    expect(await screen.findByText(/cannot be reached just now/)).toHaveTextContent("Nothing typed is lost");
    vi.stubGlobal("fetch", well);
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(screen.queryByText(/cannot be reached just now/)).toBeNull());
    expect(screen.getByTestId("sign-in-prompt")).toBeInTheDocument();
    signedIn = true;
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(screen.queryByTestId("sign-in-prompt")).toBeNull());
  });

  it("someone else signing in loads the page afresh", async () => {
    world();
    const reload = vi.spyOn(window.location, "reload").mockImplementation(() => {});
    sessionStorage.setItem("tidewater.places", JSON.stringify([["k1 /p/kiln/pots", { y: 40 }]]));
    render(<SignInPrompt person="robin" bare={false} />);
    await getJson("/api/v1/x");
    signedIn = false;
    void getJson("/api/v1/x");
    await screen.findByTestId("sign-in-prompt");
    signedIn = true;
    who = { ...ADMIN_ME, person: { id: "jordan", name: "Jordan" } };
    await back();
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(sessionStorage.getItem("tidewater.places")).toBe("[]");
    expect(signInHasEnded()).toBe(true);
  });

  it("a page in display mode goes to sign in by itself, unless a card is open on it", async () => {
    world();
    const go = vi.spyOn(window.location, "assign").mockImplementation(() => {});
    window.history.pushState({}, "", "/app/p/queue/now?display=1");
    const { rerender } = render(<SignInPrompt person="robin" bare />);
    await getJson("/api/v1/x");
    signedIn = false;
    void getJson("/api/v1/x");
    await waitFor(() => expect(go).toHaveBeenCalledWith("/signin/start?next=" + encodeURIComponent("/app/p/queue/now?display=1")));
    expect(screen.queryByTestId("sign-in-prompt")).toBeNull();
    act(() => goOn());
    go.mockClear();
    rerender(<><div role="dialog" aria-label="A question" /><SignInPrompt person="robin" bare /></>);
    void getJson("/api/v1/x");
    expect(await screen.findByTestId("sign-in-prompt")).toBeInTheDocument();
    expect(go).not.toHaveBeenCalled();
  });

  it("the tab signed in on says to go back", async () => {
    world();
    openAt("/signed-in");
    expect(await screen.findByRole("heading", { name: "You are signed in" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});

describe("the console restarting mid-form", () => {
  it("a failed read of who is signed in, or of the page, never takes the form away", async () => {
    let down = false;
    const or = (body: unknown) => () => (down ? { status: 502, body: {} } : { body });
    world({ "/api/v1/me": or(ADMIN_ME), "/api/v1/settings/tags": or(RULES) });
    openAt("/settings/tags");
    await userEvent.click(await screen.findByRole("button", { name: "Add a tag" }));
    await userEvent.type(screen.getByLabelText(/^Name/), "team");
    down = true;
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("visibilitychange")); });
    await waitFor(() => expect(screen.getByTestId("console-away")).toHaveTextContent("The console is not answering"));
    expect(screen.getByLabelText(/^Name/)).toHaveValue("team");
  });
});
