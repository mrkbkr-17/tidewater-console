import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "@/App";
import { mockApi } from "@/components/blocks/ops-testkit";
import { SETUP_OVER } from "@/pages/first-run/Nudge";

// A pick on an open form stays when the tool's form is read again, also a pick of the answer the form started with.
// The new answer is drawn a moment after it is read, so each test waits for that before it looks.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const API = "/api/v1/plugins/lamps", FORM = API + "/forms/lamp_light";
const TOOL = { id: "lamps", name: "Lamps", version: "1.0.0", answering: true, section: { label: "Lamps" },
  tabs: [{ key: "all", label: "Lamps", kind: "list", source: "/v1/pages/tab/all" }], request_types: [], agents: [], now_checks: [] };
const LIST = { contract: "v1", kind: "list", title: "Lamps", empty: "None.", rows: [{ key: "a", title: "hall", open: "/v1/pages/lamps/a" }] };
const LAMP = { contract: "v1", kind: "detail", title: "hall", facts: [], actions: [{ key: "light", label: "Set the light", form: "/v1/forms/lamp_light" }] };
const form = (start = "read", more: object = {}) => ({ contract: "v1", kind: "form", title: "Light for hall", submit: { label: "Continue", plan: { action: "light" } }, fields: [
  { key: "shape", label: "Lamp may", kind: "choice", required: true, default: start, choices: ["read", "upload", "off"].map((v) => ({ value: v, label: v })), ...more },
  { key: "origins", label: "Rooms", kind: "list" }] });

async function open(answers: (n: number) => object) {
  let n = 0;
  const calls = mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [API + "/pages/tab/all"]: LIST, [API + "/pages/lamps/a"]: LAMP, [FORM]: () => ({ status: 200, body: answers(n++) }),
    ["POST " + API + "/plan"]: { status: "planned", plan: { x: 1 }, summary: "Set." } });
  localStorage.setItem(SETUP_OVER, "1");
  window.history.pushState({}, "", "/app/p/lamps/all");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App client={client} />);
  await userEvent.click(await screen.findByRole("button", { name: /hall/ }));
  await userEvent.click(await screen.findByRole("button", { name: "Set the light" }));
  await screen.findByRole("radio", { name: "off" });
  const again = async () => { const was = n; await act(async () => { await client.refetchQueries({ queryKey: ["plugins", "lamps", "form"] }); await new Promise((r) => setTimeout(r, 30)); }); expect(n).toBeGreaterThan(was); };
  const focus = async () => { await act(async () => { await client.invalidateQueries({ queryKey: ["plugins"], refetchType: "none" }); window.dispatchEvent(new Event("visibilitychange")); document.dispatchEvent(new Event("visibilitychange")); }); await waitFor(() => expect(n).toBeGreaterThan(1)); await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); };
  return { calls, client, again, focus };
}
const radio = (name: string) => within(screen.getByTestId("sheet")).getByRole("radio", { name });
const pick = (name: string) => userEvent.click(radio(name));

describe("a pick on an open form", () => {
  it.each([
    ["the same answer", () => form()],
    ["other words", (n: number) => form("read", { help: "Read " + n })],
    ["another starting answer", (n: number) => form(n ? "upload" : "read")],
    ["the pick as its starting answer, then not", (n: number) => form(["read", "off", "read"][n] ?? "read")],
  ])("stays when the form is read again with %s", async (_, answers) => {
    const { again, calls } = await open(answers);
    await pick("off");
    await again(); expect(radio("off")).toBeChecked();
    await again(); expect(radio("off")).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith("/plan"))?.body).toMatchObject({ fields: { shape: "off" } }));
  });
  it("stays when the window gets the focus back", async () => {
    const { focus } = await open((n) => form("read", { help: "Read " + n }));
    await pick("off"); await focus(); expect(radio("off")).toBeChecked();
  });
  it("stays when it is the starting answer, picked after another", async () => {
    const { again } = await open((n) => form(n ? "read" : "off"));
    await pick("upload"); await pick("off"); await again(); expect(radio("off")).toBeChecked();
  });
  it("stays when it was made while the form's second answer was on its way", async () => {
    const { again } = await open((n) => form(n ? "read" : "off"));
    let answer = () => {};
    const late = new Promise<void>((r) => { answer = r; }), ask = fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => { if (url.includes("/forms/")) await late; return ask(url, init); }));
    const second = again();
    await pick("upload"); await pick("off");
    answer(); await second;
    expect(radio("off")).toBeChecked();
  });
  it("gives way to the tool's new answer where nothing was picked", async () => {
    const { again } = await open((n) => form(n ? "upload" : "read"));
    await again(); expect(radio("upload")).toBeChecked();
  });
  it("stays when the form's read is dropped and made anew", async () => {
    const { client } = await open(() => form());
    await pick("off");
    await act(async () => { await client.resetQueries({ queryKey: ["plugins", "lamps", "form"] }); await new Promise((r) => setTimeout(r, 30)); });
    await screen.findByRole("radio", { name: "off" }); expect(radio("off")).toBeChecked();
  });
});
