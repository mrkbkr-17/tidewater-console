import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { cleanUpdates } from "@/lib/updates";
import { quietWords } from "./Updates";
import { aptSee, aptWords } from "./UpdatesApt";

// Update available: the Now box line, Settings > Updates.

const OFFER = { set: "2026.12.3", channel: "stable", security: true, needs_first: null, parts: [
  { part: "tidewater-s3", from: "0.7.0", to: "0.7.1", notes: "Fixed: a made-up thing." },
  { part: "tidewater-glue", from: null, to: "0.2.0", notes: "" }] };
const VIEW = { check: "daily", channel: "stable", sample: false, running: { set: "2026.12.2", channel: "stable" }, console: "0.1.0",
  problem: null, checked_at: Math.floor(Date.now() / 1000) - 7200, reached: true, why: "", offer: OFFER, command: "" };
const BASE = { "/api/v1/plugins": { plugins: [], registered: [] }, "/api/v1/plugins/now": { lines: [] } };

afterEach(() => vi.unstubAllGlobals());

describe("Now", () => {
  it("has a quiet line when a newer set is out, which opens Settings > Updates", async () => {
    mockApi({ ...BASE, "/api/v1/updates": { ...VIEW, offer: { ...OFFER, security: false } } });
    openAt("/");
    const line = await screen.findByRole("link", { name: /Tidewater 2026\.12\.3 is available/ });
    expect(line).toHaveAttribute("href", "/app/settings/updates");
  });

  it("says nothing when there is none, or when the answer is missing", async () => {
    mockApi({ ...BASE, "/api/v1/updates": { ...VIEW, offer: null } });
    const a = openAt("/");
    await screen.findByText(/No tool is plugged in yet/);
    expect(screen.queryByText(/is available/)).toBeNull();
    a.unmount();
    mockApi(BASE);
    openAt("/");
    await screen.findByText(/No tool is plugged in yet/);
    expect(screen.queryByText(/is available/)).toBeNull();
  });
});

describe("Settings > Updates", () => {
  it("shows what changes, with notes, and the security mark", async () => {
    mockApi({ ...BASE, "/api/v1/updates": VIEW });
    openAt("/settings/updates");
    expect(await screen.findByRole("heading", { name: "Tidewater 2026.12.3 is available" })).toBeVisible();
    expect(screen.getByText("Security fix")).toBeVisible();
    expect(screen.getByText("This console runs Tidewater 2026.12.2.")).toBeVisible();
    const rows = within(screen.getByRole("list", { name: "What changes" })).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("0.7.0 → 0.7.1");
    expect(rows[0]).toHaveTextContent("Fixed: a made-up thing.");
    expect(rows[1]).toHaveTextContent("No notes for this part.");
    expect(screen.getByText("2h ago").closest("p")).toHaveTextContent("Checked 2h ago.");
  });

  it("saves the channel and the check as they are picked", async () => {
    const edge = { ...VIEW, channel: "edge", offer: { ...OFFER, set: "2026.12.4", channel: "edge", security: false, needs_first: "2026.12.3" } };
    const calls = mockApi({ ...BASE, "/api/v1/updates": VIEW,
      "PUT /api/v1/settings/updates": (_u: string, b: unknown) => ((b as { check?: string }).check
        ? { body: { ...VIEW, check: "off", offer: null } } : { body: edge }) });
    openAt("/settings/updates");
    await userEvent.click(await screen.findByRole("radio", { name: /^Edge/ }));
    expect(await screen.findByRole("heading", { name: "Tidewater 2026.12.4 is available" })).toBeVisible();
    expect(screen.getByText(/needs 2026\.12\.3 or later first/)).toBeVisible();
    await userEvent.click(screen.getByRole("radio", { name: /^Edge/ }));   // already chosen: nothing is sent
    await userEvent.click(screen.getByRole("radio", { name: /^Off/ }));
    expect(await screen.findByText("The update check is off.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Check now" })).toBeNull();
    expect(calls.filter((c) => c.method === "PUT").map((c) => c.body)).toEqual([{ channel: "edge" }, { check: "off" }]);
  });

  it("checks now, and says why a check or a choice failed", async () => {
    mockApi({ ...BASE, "/api/v1/updates": { ...VIEW, offer: null, running: null },
      "POST /api/v1/updates/check": { ...VIEW, offer: null, reached: false, why: "the address answered HTTP 404" },
      "PUT /api/v1/settings/updates": () => ({ status: 500, body: { error: "The choice could not be saved." } }) });
    openAt("/settings/updates");
    expect(await screen.findByText("Nothing newer on Stable.")).toBeVisible();
    expect(screen.getByText(/runs version 0\.1\.0, not a numbered set yet/)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Check now" }));
    expect(await screen.findByText(/could not read the published list/)).toBeVisible();
    expect(screen.getByText(/the address answered HTTP 404/)).toBeVisible();
    await userEvent.click(screen.getByRole("radio", { name: /^Edge/ }));
    expect(await screen.findByText("The choice could not be saved.")).toBeVisible();
  });

  it("says so when the state cannot be read", async () => {
    mockApi({ ...BASE, "/api/v1/updates": () => ({ status: 500, body: { error: "Made-up failure." } }) });
    openAt("/settings/updates");
    expect(await screen.findByText(/Made-up failure/)).toBeVisible();
  });
});

describe("odd answers", () => {
  it("are read into the shape the page draws", () => {
    const v = cleanUpdates({ offer: { set: "2026.12.3", parts: [null, { part: "a" }, { part: "a", to: "1", notes: 3 }] }, checked_at: "x", running: [] });
    expect(v.offer).toEqual({ set: "2026.12.3", channel: "stable", security: false, needs_first: null, parts: [{ part: "a", from: null, to: "1", notes: "" }] });
    expect(v).toMatchObject({ check: "daily", running: null, checked_at: null, reached: null, command: "" });
    expect(cleanUpdates("x").offer).toBeNull();
  });
  it("why nothing is offered, in one sentence", () => {
    const v = cleanUpdates({ ...VIEW, offer: null });
    expect(quietWords({ ...v, checked_at: null })).toBe("Not checked yet.");
    expect(quietWords({ ...v, channel: "edge" })).toBe("Nothing newer on Edge.");
    expect(quietWords({ ...v, problem: "Unreadable." })).toMatch(/^Unreadable\. Nothing is offered/);
  });
});

// Settings > Updates where apt installed Tidewater.
const LINE = "sudo apt update && sudo apt install --only-upgrade 'tidewater*'";
const NOON = new Date(2026, 11, 23, 12, 0).getTime() / 1000;   // the person's own noon, made-up
const part = (name: string, installed: string, candidate: string | null, newer = false) =>
  ({ package: name.toLowerCase().replace(/\W+/g, "-"), name, installed, candidate, newer });
const APT = { state: "current", refreshed_at: NOON - 5 * 3600 - 35 * 60, days: 0, channel: "stable", source: "apt.example.test", command: LINE,
  parts: [part("Tidewater console", "0.3.0", "0.3.0"), part("Tidewater for Amazon S3", "0.8.0", "0.8.0")] };
const NEWER = { ...APT, state: "newer", parts: [part("Tidewater console", "0.3.0", "0.3.1", true), part("Tidewater for Amazon S3", "0.8.0", "0.8.1", true)] };
const BLANK = [part("Tidewater console", "0.3.0", null), part("Tidewater for Amazon S3", "0.8.0", null)];
const STALE = { ...APT, state: "stale", refreshed_at: NOON - 9 * 86400, days: 9, parts: BLANK };
const NEVER = { ...APT, state: "never", refreshed_at: null, days: null, parts: BLANK };
const onApt = (apt: unknown) => ({ ...VIEW, offer: null, checked_at: null, reached: null, by_apt: true, command: LINE, apt });
const cells = () => within(screen.getByRole("table", { name: "Parts" })).getAllByRole("row").map((r) => Array.from(r.querySelectorAll("th,td")).map((c) => c.textContent));

describe("Settings > Updates on an apt install", () => {
  const show = async (apt: unknown) => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOON * 1000 });
    const calls = mockApi({ ...BASE, "/api/v1/updates": onApt(apt) });
    openAt("/settings/updates");
    await screen.findByRole("heading", { name: "How Tidewater knows" });
    return calls;
  };
  afterEach(() => vi.useRealTimers());

  it("everything is up to date: the parts, when it looked, and no line to run", async () => {
    const calls = await show(APT);
    expect(screen.getByText("Up to date")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Everything is up to date." })).toBeVisible();
    expect(screen.getByText("Nothing to do. When something newer is out, this page and Home say so.")).toBeVisible();
    expect(screen.getByText("What is installed on this computer, and whether something newer is out.")).toBeVisible();
    expect(cells()).toEqual([["Part", "Installed here", "Newest offered"], ["Tidewater console", "0.3.0", "Same"], ["Tidewater for Amazon S3", "0.8.0", "Same"]]);
    expect(screen.getByText(/This computer last looked for new versions today at/)).toHaveTextContent("This computer last looked for new versions today at 06:25.");
    expect(screen.queryByTestId("copy-box")).toBeNull();
    expect(screen.queryByRole("heading", { name: /How to update|Look now/ })).toBeNull();
    expect(screen.getByText(/This computer gets Tidewater from/)).toHaveTextContent("This computer gets Tidewater from apt.example.test");
    expect(screen.getByText("Ubuntu looks for new versions by itself, usually once a day. Debian may only look when you run the update line. The list of newest versions comes from apt.tidewater.tools, and Tidewater reads it here, on this computer.")).toBeVisible();
    expect(screen.getByText("Like any website, apt.tidewater.tools can see your computer’s internet address. Tidewater adds nothing about you or your AWS account.")).toBeVisible();
    expect(screen.queryByText(/makes no call|The list is brought up to date/)).toBeNull();
    expect(screen.queryByText(/the line above/)).toBeNull();
    expect(screen.getByText(/there is no update button here on purpose/)).toBeVisible();
    // Nothing of the other kinds of install: no check, no choices, no helper, nothing sent.
    expect(screen.queryByRole("button", { name: /Check now|Update…/ })).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByText(/Channel|Look for updates|What's new|did not finish|\bset\b|GitHub/)).toBeNull();
    expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
    expect(calls.some((c) => c.url.endsWith("/run") || c.url.endsWith("/check"))).toBe(false);
  });

  it("an update is ready: the newer versions and the one line, copied as it is", async () => {
    const copied: string[] = [];
    await show(NEWER);
    Object.defineProperty(navigator, "clipboard", { value: { writeText: (t: string) => { copied.push(t); return Promise.resolve(); } }, configurable: true });
    expect(screen.getByText("Update ready")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Newer versions of 2 parts are out." })).toBeVisible();
    expect(screen.getByText("Updating is one line that you run yourself. It is below, with what it does.")).toBeVisible();
    expect(cells().slice(1)).toEqual([["Tidewater console", "0.3.0", "0.3.1"], ["Tidewater for Amazon S3", "0.8.0", "0.8.1"]]);
    expect(screen.getByRole("heading", { name: "How to update" })).toBeVisible();
    expect(screen.getByText("This line asks for the newest list, then updates only Tidewater. Nothing else on the computer is changed.")).toBeVisible();
    expect(screen.getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Open a terminal on the computer that runs Tidewater.",
      "Copy this line, paste it and press Enter. It asks for your password."]);
    expect(screen.getByTestId("copy-box")).toHaveTextContent(LINE);
    expect(screen.getByText("Ubuntu looks for new versions by itself, usually once a day. Debian may only look when you run the update line. The list of newest versions comes from apt.tidewater.tools, and Tidewater reads it here, on this computer.")).toBeVisible();
    expect(screen.getByText("What you should see:").parentElement!.textContent).toBe('What you should see: the two parts listed with their new versions, and the question "Do you want to continue?". Type Y and press Enter.');
    expect(screen.getByText("What happens next:").parentElement!.textContent).toBe("What happens next: Tidewater restarts by itself, which takes about a minute. You are signed out on purpose, so sign in again. Your settings and your AWS connection stay as they are.");
    screen.getByRole("button", { name: "Copy the update line" }).click();
    await waitFor(() => expect(copied).toEqual([LINE]));
  });

  it("the list is old: nothing is said of what is newest, and the line looks", async () => {
    await show(STALE);
    expect(screen.getByText("Not sure")).toBeVisible();
    expect(screen.getByRole("heading", { name: "There may be something newer." })).toBeVisible();
    expect(screen.getByText("This computer has not looked for new versions for 9 days, so Tidewater cannot say. The line below looks, and updates if there is something.")).toBeVisible();
    expect(cells().slice(1)).toEqual([["Tidewater console", "0.3.0", "Not known"], ["Tidewater for Amazon S3", "0.8.0", "Not known"]]);
    expect(screen.getByText(/This computer last looked for new versions on/)).toHaveTextContent("This computer last looked for new versions on Dec 14.");
    expect(screen.getByRole("heading", { name: "Look now, and update" })).toBeVisible();
    expect(screen.getByText("This line asks for the newest list, then updates only Tidewater if something newer is out. Nothing else on the computer is changed.")).toBeVisible();
    expect(screen.getByText("What you should see:").parentElement!.textContent).toBe('What you should see: either the parts with their new versions and the question "Do you want to continue?" (type Y and press Enter), or "Upgrading: 0", which means you already have the newest (older versions of apt write "0 upgraded").');
    expect(screen.getByTestId("copy-box")).toHaveTextContent(LINE);
  });

  it("no record of when it looked: it never says the computer has not looked", async () => {
    await show(NEVER);
    expect(screen.getByText("Not sure")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Tidewater cannot tell on this computer." })).toBeVisible();
    expect(screen.getByText("Tidewater finds no record of when this computer last looked for new versions. Some computers never write it down, so this page may say the same after you run the line below. The line itself tells you: if it says \"Upgrading: 0\", you have the newest.")).toBeVisible();
    expect(screen.getByText("When this computer last looked for new versions is not known.")).toBeVisible();
    expect(document.body).not.toHaveTextContent("has not looked");
    expect(cells().slice(1).map((r) => r[2])).toEqual(["Not known", "Not known"]);
    expect(screen.getByRole("heading", { name: "Look now, and update" })).toBeVisible();
    expect(screen.getByTestId("copy-box")).toHaveTextContent(LINE);
  });

  it("with example data it draws the made-up versions the console sends, and still checks nothing", async () => {
    // The console's own made-up answer in sample mode (update_check._sample_apt; tests/test_apt_updates.py holds
    // that apt on the computer is not asked for it).
    const made = { state: "newer", refreshed_at: NOON - 2 * 3600, days: 0, channel: "stable", source: "apt.example.test", command: LINE, parts: [
      { package: "tidewater-console", name: "Tidewater console", installed: "0.3.0", candidate: "0.3.1", newer: true },
      { package: "tidewater-s3", name: "Tidewater for Amazon S3", installed: "0.8.0", candidate: "0.8.1", newer: true }] };
    vi.useFakeTimers({ toFake: ["Date"], now: NOON * 1000 });
    const calls = mockApi({ ...BASE, "/api/v1/updates": { ...onApt(made), sample: true, console: "9.9.9", running: null } });
    openAt("/settings/updates");
    await screen.findByRole("heading", { name: "How Tidewater knows" });
    expect(screen.getByRole("heading", { name: "Newer versions of 2 parts are out." })).toBeVisible();
    expect(cells().slice(1)).toEqual([["Tidewater console", "0.3.0", "0.3.1"], ["Tidewater for Amazon S3", "0.8.0", "0.8.1"]]);
    expect(screen.getByText(/This computer last looked for new versions today at/)).toHaveTextContent("today at 10:00.");
    expect(screen.getByText(/This computer gets Tidewater from/)).toHaveTextContent("This computer gets Tidewater from apt.example.test");
    expect(screen.getByTestId("copy-box")).toHaveTextContent(LINE);
    expect(screen.getByRole("main")).not.toHaveTextContent("9.9.9");   // the version that really runs is not on the page
    expect(screen.queryByRole("button", { name: /Check now|Update…/ })).toBeNull();
    expect(screen.queryByText(/2026\.12\.\d is available/)).toBeNull();   // nor the made-up sets of other installs
    expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
  });

  it("says so when the computer's answer for a part could not be read, and guesses nothing", async () => {
    await show({ ...APT, state: "unknown", source: null, parts: [part("Tidewater console", "0.3.0", "0.3.0"), { ...part("Tidewater for Amazon S3", "", null), installed: null }] });
    expect(screen.getByText("Not sure")).toBeVisible();
    expect(screen.getByText("This computer's list of software could not be read just now. The line below looks, and updates if there is something.")).toBeVisible();
    expect(cells().slice(1)).toEqual([["Tidewater console", "0.3.0", "Same"], ["Tidewater for Amazon S3", "Not known", "Not known"]]);
    expect(screen.getByRole("heading", { name: "Look now, and update" })).toBeVisible();
    expect(screen.queryByText(/This computer gets Tidewater from/)).toBeNull();
  });

  // Stable or Edge: the card shows which one, and how to switch. It switches nothing.
  const tiles = () => ["Stable", "Edge"].map((n) => screen.getByRole("button", { name: new RegExp("^" + n) }));
  const said = (lead: string) => screen.getByText(lead).parentElement!.textContent;

  it("Stable or Edge: says which one the computer follows, and picking Edge only shows how to switch", async () => {
    const copied: string[] = [];
    const calls = await show(NEWER);
    Object.defineProperty(navigator, "clipboard", { value: { writeText: (t: string) => { copied.push(t); return Promise.resolve(); } }, configurable: true });
    const card = screen.getByRole("heading", { name: "Stable or Edge" }).parentElement!;
    expect(within(card).getByText(/versions now\. Picking a tile/).textContent).toBe("This computer gets Stable versions now. Picking a tile only shows you how to switch. Nothing changes until you run the line yourself.");
    const [stable, edge] = tiles();
    expect(stable).toHaveTextContent("StableVersions that passed every test. What this computer gets now.");
    expect(edge).toHaveTextContent("EdgeNewest fixes, less tested. Show me how to switch.");
    expect([stable.getAttribute("aria-pressed"), edge.getAttribute("aria-pressed")]).toEqual(["true", "false"]);
    expect(screen.queryByText(/tidewater-console channel/)).toBeNull();
    expect(screen.getAllByTestId("copy-box")).toHaveLength(1);   // the update line alone
    await userEvent.click(edge);
    expect([stable.getAttribute("aria-pressed"), edge.getAttribute("aria-pressed")]).toEqual(["false", "true"]);
    const how = screen.getByRole("region", { name: "How to switch to Edge" });
    expect(said("What Edge means:")).toBe("What Edge means: you get each fix as soon as it is built, before it has had the full round of tests. Good for trying things early. Not for a computer other people rely on.");
    expect(within(how).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Open a terminal on the computer that runs Tidewater.",
      "Copy this line, paste it and press Enter. It asks for your password."]);
    expect(within(how).getByTestId("copy-box")).toHaveTextContent("sudo tidewater-console channel edge");
    expect(said("What it does:")).toBe("What it does: it changes one file, the one that tells this computer where Tidewater comes from. It installs nothing. This page then says Edge, and the update line above brings the Edge versions.");
    expect(said("To go back:")).toBe('To go back: run the same line with "stable" in place of "edge". You keep the version you have until Stable catches up with it.');
    within(how).getByRole("button", { name: "Copy the line that switches to Edge" }).click();
    await waitFor(() => expect(copied).toEqual(["sudo tidewater-console channel edge"]));
    // Back to the tile of what it has: the how-to goes away. Nothing was sent at any point.
    await userEvent.click(stable);
    expect(screen.queryByRole("region", { name: /How to switch/ })).toBeNull();
    expect(screen.getByText(/versions now\. Picking a tile/)).toHaveTextContent("This computer gets Stable versions now.");
    expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("Stable or Edge on a computer that follows Edge: the other way round, with no line above when all is up to date", async () => {
    await show({ ...APT, channel: "edge" });
    expect(screen.getByText(/versions now\. Picking a tile/)).toHaveTextContent("This computer gets Edge versions now.");
    const [stable, edge] = tiles();
    expect(edge).toHaveTextContent("EdgeNewest fixes, less tested. What this computer gets now.");
    expect(stable).toHaveTextContent("StableVersions that passed every test. Show me how to switch.");
    expect(edge).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByTestId("copy-box")).toBeNull();
    await userEvent.click(stable);
    const how = screen.getByRole("region", { name: "How to switch to Stable" });
    expect(within(how).getByTestId("copy-box")).toHaveTextContent("sudo tidewater-console channel stable");
    expect(screen.queryByText("What Edge means:")).toBeNull();
    expect(said("What it does:")).toBe("What it does: it changes one file, the one that tells this computer where Tidewater comes from. It installs nothing and takes nothing away. This page then says Stable. You keep the version you have until Stable catches up with it.");
    expect(said("To go to Edge again:")).toBe('To go to Edge again: run the same line with "edge" in place of "stable".');
  });

  it("Stable or Edge: with everything up to date no update line is above, and the words say where it is", async () => {
    await show(APT);
    await userEvent.click(tiles()[1]);
    expect(said("What it does:")).toBe("What it does: it changes one file, the one that tells this computer where Tidewater comes from. It installs nothing. This page then says Edge, and the update line, shown in the terminal when this one is done, brings the Edge versions.");
  });

  it("Stable or Edge: when which one cannot be read, the card says so and shows no line and no tile", async () => {
    await show({ ...NEWER, channel: null });
    const card = screen.getByRole("heading", { name: "Stable or Edge" }).parentElement!;
    expect(within(card).getByText(/could not read which one/).textContent).toBe("Tidewater could not read which one this computer follows, so it shows no line to switch. The file that says where this computer gets Tidewater from is not written the way the install guide writes it.");
    expect(within(card).queryByRole("button")).toBeNull();
    expect(within(card).queryByTestId("copy-box")).toBeNull();
    expect(screen.queryByText(/tidewater-console channel/)).toBeNull();
  });

  it("counts the parts in its words", () => {
    const one = cleanUpdates(onApt({ ...NEWER, parts: [NEWER.parts[0], APT.parts[1]] })).apt!;
    expect(aptWords(one).headline).toBe("A newer version of 1 part is out.");
    expect(aptSee(one)).toBe('the part listed with its new version, and the question "Do you want to continue?". Type Y and press Enter.');
    const three = cleanUpdates(onApt({ ...NEWER, parts: [...NEWER.parts, part("Tidewater for Kites", "0.1.0", "0.2.0", true)] })).apt!;
    expect(aptWords(three).headline).toBe("Newer versions of 3 parts are out.");
    expect(aptSee(three)).toMatch(/^the three parts listed/);
    expect(aptWords(cleanUpdates(onApt({ ...STALE, days: null })).apt!).under).toMatch(/for more than 7 days/);
  });

  it("an odd answer never blanks the page, and one from an older console draws the page as before", async () => {
    expect(cleanUpdates(onApt({ state: "soon", parts: [{ name: 7 }, { name: "Tidewater console", installed: 3, candidate: {}, newer: true }], days: -2, channel: "beta", source: 4 })).apt)
      .toEqual({ state: "unknown", refreshed_at: null, days: null, channel: null, source: null, command: "",
        parts: [{ package: "", name: "Tidewater console", installed: null, candidate: null, newer: false }] });
    expect(cleanUpdates(onApt("x")).apt).toBeNull();
    expect(cleanUpdates({ ...VIEW, apt: APT }).apt).toBeNull();   // not an apt install: the list is not read
    mockApi({ ...BASE, "/api/v1/updates": { ...onApt(undefined), command: "sudo apt update" } });
    openAt("/settings/updates");
    expect(await screen.findByText("Not checked yet.")).toBeVisible();
    expect(screen.getByRole("radio", { name: /^Stable/ })).toBeVisible();
  });

  it("Home says a newer version is out, and nothing otherwise", async () => {
    mockApi({ ...BASE, "/api/v1/updates": onApt(NEWER) });
    const a = openAt("/");
    expect(await screen.findByRole("link", { name: /A newer version of Tidewater is out/ })).toHaveAttribute("href", "/app/settings/updates");
    a.unmount();
    for (const apt of [APT, STALE, NEVER]) {
      mockApi({ ...BASE, "/api/v1/updates": onApt(apt) });
      const b = openAt("/");
      await screen.findByText(/No tool is plugged in yet/);
      expect(screen.queryByText(/newer version|is available/)).toBeNull();
      b.unmount();
    }
  });
});
