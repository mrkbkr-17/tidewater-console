import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { signedOutElsewhere, signedOutInOtherTab } from "@/lib/api";
import { startPlaces } from "@/lib/places";

// Sign-in sessions in the browser: an ended sign-in, Sign out in this tab
// and in another, and a Sign out that fails. Made-up people; the server is a stand-in.

const clearMark = () => { document.cookie = "tw_signed_out=; max-age=0; path=/"; };
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); vi.restoreAllMocks(); clearMark(); });

const EMPTY = { "/api/v1/plugins": { plugins: [] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };
const ENDED = () => ({ status: 401, body: { error: "Sign in first." } });

describe("the signed-out mark", () => {
  it("is read only as the whole cookie tw_signed_out=1", () => {
    expect(signedOutElsewhere("")).toBe(false);
    expect(signedOutElsewhere("tw_signed_out=1")).toBe(true);
    expect(signedOutElsewhere("theme=dark;  tw_signed_out=1 ; x=2")).toBe(true);
    expect(signedOutElsewhere("tw_signed_out=0")).toBe(false);
    expect(signedOutElsewhere("xtw_signed_out=1")).toBe(false);
    expect(signedOutElsewhere("tw_signed_out=11")).toBe(false);
    expect(signedOutElsewhere("tw_console=v1.a.b")).toBe(false);
  });

  it("reads the page's own cookies when given none", () => {
    expect(signedOutElsewhere()).toBe(false);
    document.cookie = "tw_signed_out=1; path=/";
    expect(signedOutElsewhere()).toBe(true);
  });
});

describe("a 401 outside tests", () => {
  it("after Sign out in another tab, goes to the signed-out page instead of signing straight back in", async () => {
    vi.stubEnv("MODE", "production");
    document.cookie = "tw_signed_out=1; path=/";
    const { getJson } = await import("@/lib/api");
    const go = vi.spyOn(window.location, "assign").mockImplementation(() => {});
    window.history.pushState({}, "", "/app/settings/tags");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    await getJson("/api/v1/me").catch(() => undefined);
    expect(go).toHaveBeenCalledWith("/signin/signed-out");
    window.history.pushState({}, "", "/app/");
  });

  it("with no mark, an ended sign-in still goes to sign in and back", async () => {
    vi.stubEnv("MODE", "production");
    const { getJson } = await import("@/lib/api");
    const go = vi.spyOn(window.location, "assign").mockImplementation(() => {});
    window.history.pushState({}, "", "/app/p/lamps?room=attic");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    await getJson("/api/v1/plugins").catch(() => undefined);
    expect(go).toHaveBeenCalledWith("/signin/start?next=" + encodeURIComponent("/app/p/lamps?room=attic"));
    window.history.pushState({}, "", "/app/");
  });
});

describe("the frame when who is signed in cannot be read", () => {
  it("an ended sign-in says so with Sign in again back to this page, not 'could not reach'", async () => {
    mockApi({ ...EMPTY, "/api/v1/me": ENDED });
    openAt("/settings/tags");
    expect(await screen.findByText(/Your sign-in has ended/)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Sign in again" });
    expect(link).toHaveAttribute("href", "/signin/start?next=" + encodeURIComponent("/app/settings/tags"));
    expect(screen.queryByText(/could not reach its server/)).toBeNull();
  });

  it("after Sign out in another tab it says the person signed out", async () => {
    document.cookie = "tw_signed_out=1; path=/";
    mockApi({ ...EMPTY, "/api/v1/me": ENDED });
    openAt("/");
    expect(await screen.findByText(/You signed out of the console/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in again" })).toBeInTheDocument();
  });

  it("a server that fails says its own words (not 'could not reach'), with no sign-in link", async () => {
    mockApi({ ...EMPTY, "/api/v1/me": () => ({ status: 500, body: { error: "Something went wrong." } }) });
    openAt("/");
    expect(await screen.findByText("Something went wrong.")).toBeInTheDocument();
    expect(screen.queryByText(/could not reach its server/)).toBeNull();
    expect(screen.queryByRole("link", { name: "Sign in again" })).toBeNull();
  });
});

describe("Sign out", () => {
  it("ends the session on the server and goes where the server says", async () => {
    const go = vi.spyOn(window.location, "assign").mockImplementation(() => {});
    const calls = mockApi({ ...EMPTY, "POST /signin/sign-out": () => ({ body: { signed_out: true, next: "https://idp.example.com/logout" } }) });
    openAt("/");
    await userEvent.click((await screen.findAllByRole("button", { name: "Sign out" }))[0]);
    await waitFor(() => expect(go).toHaveBeenCalledWith("https://idp.example.com/logout"));
    expect(calls.filter((c) => c.url === "/signin/sign-out" && c.method === "POST")).toHaveLength(1);
  });

  it.each(["here", "in another tab"])("%s leaves nothing of the visit in this tab: the next person's Back opens no card of the last one's", async (where) => {
    const go = vi.spyOn(window.location, "assign").mockImplementation(() => {});
    mockApi({ ...EMPTY, "POST /signin/sign-out": () => ({ body: { signed_out: true, next: "" } }) });
    sessionStorage.setItem("tidewater.places", JSON.stringify([["k1 /p/kiln/pots", { y: 40, kept: { card: { title: "Blue pot" } } }]]));
    startPlaces();
    openAt("/");
    const button = (await screen.findAllByRole("button", { name: "Sign out" }))[0];
    if (where === "here") await userEvent.click(button);
    else signedOutInOtherTab();
    await waitFor(() => expect(go).toHaveBeenCalledWith("/signin/signed-out"));
    window.dispatchEvent(new Event("pagehide"));
    expect(sessionStorage.getItem("tidewater.places") ?? "").not.toContain("Blue pot");
  });

  it.each([["somebody else", "kim", false], ["the same person", ADMIN_ME.person.id, true]])("after a sign-in that ran out, %s signing in: the kept cards", async (_, before, stay) => {
    vi.spyOn(window.location, "reload").mockImplementation(() => {});
    mockApi(EMPTY);
    sessionStorage.setItem("tidewater.places.person", before);
    sessionStorage.setItem("tidewater.places", JSON.stringify([["k1 /p/kiln/pots", { y: 40, kept: { card: { title: "Blue pot" } } }]]));
    startPlaces();
    openAt("/");
    await waitFor(() => expect(sessionStorage.getItem("tidewater.places.person")).toBe(ADMIN_ME.person.id));
    window.dispatchEvent(new Event("pagehide"));
    expect((sessionStorage.getItem("tidewater.places") ?? "").includes("Blue pot")).toBe(stay);
  });

  it("with no next address, goes to the signed-out page", async () => {
    const go = vi.spyOn(window.location, "assign").mockImplementation(() => {});
    mockApi({ ...EMPTY, "POST /signin/sign-out": () => ({ body: { signed_out: true, next: "" } }) });
    openAt("/");
    await userEvent.click((await screen.findAllByRole("button", { name: "Sign out" }))[0]);
    await waitFor(() => expect(go).toHaveBeenCalledWith("/signin/signed-out"));
  });

  it("that the console refuses says why and stays on the page, still signed in", async () => {
    const go = vi.spyOn(window.location, "assign").mockImplementation(() => {});
    mockApi({ ...EMPTY, "POST /signin/sign-out": () => ({ status: 403, body: { error: "Changes are accepted from this console's own pages only." } }) });
    openAt("/");
    await userEvent.click((await screen.findAllByRole("button", { name: "Sign out" }))[0]);
    expect(await screen.findByText(/own pages only/)).toBeInTheDocument();
    expect(go).not.toHaveBeenCalled();
    expect(screen.getAllByRole("button", { name: "Sign out" })[0]).toBeEnabled();
    expect(screen.getAllByText(ADMIN_ME.person.name).length).toBeGreaterThan(0);
  });

  it("with the console out of reach says so in plain words", async () => {
    mockApi({ ...EMPTY });
    const base = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/signin/sign-out") throw new TypeError("Failed to fetch");
      return (base as typeof fetch)(url, init);
    }));
    openAt("/");
    await userEvent.click((await screen.findAllByRole("button", { name: "Sign out" }))[0]);
    expect(await screen.findByText(/Could not reach the console/)).toBeInTheDocument();
  });
});
