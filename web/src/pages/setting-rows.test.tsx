import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";

// Settings as rows, each changed by a plan (contract section 5), with a made-up tool, Mill.

afterEach(() => vi.unstubAllGlobals());

const API = "/api/v1/plugins/mill/settings";
const ROWS = `${API}-rows`;
const TOOL = { id: "mill", name: "Mill", version: "1.0.0", answering: true, section: { label: "Mill" }, request_types: [], settings: true, settings_page: true,
  tabs: [{ key: "start", label: "Overview", kind: "summary", source: "/v1/pages/start" }] };
const flip = (key: string, on: boolean, more = {}) => ({ label: on ? "Turn on" : "Turn off", plan: { action: "set-switch", fields: { key, on } }, ...more });
const PAGE = { title: "Mill settings", state: "another-way", pill: { text: "Connected", tone: "ok" }, wrong: null, empty: null, not_yet: "Not here yet: its role.",
  parts: [{ key: "connection", title: "Connection", line: "" }, { key: "checking", title: "Checking", line: "Saved on this computer." }],
  settings: [{ key: "only", part: "connection", label: "Only this river", value: false, line: "Off. Another river could show here.", button: flip("only", true) },
    { key: "rules", part: "checking", label: "What counts as risky", value: 1, line: "1 of 2 rules are on.", open: "/v1/settings/rules" },
    { key: "every", part: "checking", label: "Look at it", value: 15, line: "Every 15 minutes.", why: "It is changed in the settings file." }] };
const RULES = { title: "What counts as risky", line: "2 rules.", note: "Saved on this computer.", on: 1, total: 2, rows: [
  { key: "flood", label: "The river rose", value: true, line: "Look first", about: "The wheel may break.", button: flip("flood", false) },
  { key: "frost", label: "The river froze", value: false, line: "Worth a look", why: "Set in the settings file.", button: flip("frost", true, { not_now: "Set in the settings file." }) }] };

const world = (extra: Record<string, Answer> = {}) => mockApi({ "/api/v1/plugins": { plugins: [TOOL] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, [API]: () => ({ status: 404, body: { error: "Mill has no settings." } }),
  [`${ROWS}/page`]: PAGE, [`${ROWS}/rules`]: RULES,
  "POST /api/v1/plugins/mill/plan": { status: "planned", title: "Use only this river?", confirm_label: "Turn on", summary: ["Others are refused."], notes: ["Nothing else changes."], confirm_name: null, plan: { request: { key: "only", on: true } } },
  "POST /api/v1/plugins/mill/apply": { status: "done", message: "Saved, read back." }, ...extra });

describe("settings as rows", () => {
  it("shows its cards, says why a row cannot be changed, and is in the Settings menu", async () => {
    world(); openAt("/settings/tools/mill");
    expect(await screen.findByRole("heading", { level: 1, name: "Mill settings" })).toBeInTheDocument();
    expect(screen.getByText("Connected")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Checking" })).getByText("It is changed in the settings file.")).toBeInTheDocument();
    expect(screen.getByText("Not here yet: its role.")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Mill/ }).some((a) => a.getAttribute("href") === "/app/settings/tools/mill")).toBe(true);
  });

  it("a switch asks first: only the yes sends the plan, as it came, and the page is read again", async () => {
    const calls = world(); openAt("/settings/tools/mill");
    await userEvent.click(await screen.findByRole("button", { name: "Turn on: Only this river" }));
    const card = within(await screen.findByRole("dialog"));
    const yes = await card.findByRole("button", { name: "Turn on" });
    expect(calls.filter((c) => c.url.endsWith("/apply"))).toHaveLength(0);
    expect(calls.find((c) => c.url.endsWith("/plan"))?.body).toEqual({ action: "set-switch", fields: { key: "only", on: true } });
    const before = calls.filter((c) => c.url === `${ROWS}/page`).length;
    await userEvent.click(yes);
    await waitFor(() => expect(calls.find((c) => c.url.endsWith("/apply"))?.body).toEqual({ plan: { request: { key: "only", on: true } } }));
    await waitFor(() => expect(calls.filter((c) => c.url === `${ROWS}/page`).length).toBeGreaterThan(before));
  });

  it("opens the rules in the page's place; one fixed elsewhere is grey and says why", async () => {
    world(); openAt("/settings/tools/mill");
    await userEvent.click(await screen.findByRole("button", { name: "Open: What counts as risky" }));
    expect(await screen.findByText("1 of 2 are on")).toBeInTheDocument();
    expect(window.location.search).toBe("?show=rules");
    expect(screen.getByRole("button", { name: "Turn on: The river froze" })).toBeDisabled();
    expect(screen.getByText("Set in the settings file.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Back to Mill settings" }));
    expect(await screen.findByRole("list", { name: "Connection" })).toBeInTheDocument();
  });

  it("something wrong: the red box, and Check again asks the tool to look once more", async () => {
    const wrong = { ...PAGE, pill: { text: "Wrong account", tone: "broken" }, wrong: { title: "Mill reads nothing now", line: "It is the other river.", button: "Check again" } };
    const calls = world({ [`${ROWS}/page`]: (url: string) => ({ body: url.endsWith("?again=1") ? PAGE : wrong }) });
    openAt("/settings/tools/mill");
    expect(await screen.findByRole("alert")).toHaveTextContent("Mill reads nothing now");
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(screen.queryByText("Mill reads nothing now")).toBeNull());
    expect(calls.some((c) => c.url === `${ROWS}/page?again=1`)).toBe(true);
  });

  it("nothing to set yet: the tool's own words", async () => {
    world({ [`${ROWS}/page`]: { ...PAGE, pill: { text: "Not connected", tone: "idle" }, empty: { title: "Mill is not turned on yet", line: "Somebody signs in first." }, parts: [], settings: [] } });
    openAt("/settings/tools/mill");
    expect(await screen.findByText("Mill is not turned on yet")).toBeInTheDocument();
    expect(screen.getByText("Somebody signs in first.")).toBeInTheDocument();
  });

  it("an older tool, which does not say it has such a page, is not asked for it", async () => {
    const calls = world({ "/api/v1/plugins": { plugins: [{ ...TOOL, settings: undefined, settings_page: undefined }] } });
    openAt("/settings/tools/mill");
    expect(await screen.findByText(/Mill has no settings/)).toBeInTheDocument();
    expect(calls.some((c) => c.url.startsWith(ROWS))).toBe(false);
  });
});
