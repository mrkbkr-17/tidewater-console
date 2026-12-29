import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";

// The search box finds tasks and settings, over made-up tools: which group stands first, what a
// setting's line says and what opening one does, what stands there before typing, and what somebody who is not an admin finds.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });
beforeEach(() => localStorage.clear());

const tab = (key: string, label: string, more: object = {}) => ({ key, label, kind: "list", source: "/v1/pages/" + key, ...more });
const task = (key: string, label: string, line: string, words: string[], opens: object, more: object = {}) => ({ key, label, line, words, opens, ...more });
const S3 = { id: "s3", name: "S3 buckets", version: "1", answering: true, section: { label: "Amazon S3" }, settings: true,
  tabs: [tab("buckets", "Buckets", { find: true }), tab("cleanup", "Clean up", { words: ["save space"] }), tab("access", "Who has access")],
  request_types: [{ key: "bucket", label: "New bucket", form: "/v1/forms/bucket" }],
  tasks: [
    task("new", "New bucket", "Make a bucket that follows your rules.", ["create", "storage"], { form: "/v1/forms/bucket" }, { common: true }),
    task("key", "Encrypt a bucket with your own key", "Choose the key and the bucket.", ["encryption", "kms"], { page: "/v1/pages/buckets/keys" }),
    task("scan", "Turn on malware scanning", "New files are checked.", ["virus", "infected"], { setting: "scan" }),
    task("open", "See who can open a bucket", "Everyone with access, and why.", ["public", "exposed"], { tab: "access" }),
    task("old", "Find old files to delete", "Opens Clean up.", ["unused"], { tab: "cleanup" }),
    task("gone", "Opens nothing here", "Its tab is not in the list.", ["encryption"], { tab: "nowhere" }),
  ] };
const COSTS = { id: "ledger", name: "Ledger", version: "1", answering: true, section: { label: "Ledger" }, request_types: [],
  tabs: [tab("overview", "Overview", { words: ["bill", "money"] }), tab("changed", "What changed"), tab("budgets", "Budgets")],
  tasks: [task("why", "Find out why the bill went up", "Compare this month with the last one.", ["cost"], { tab: "changed" }, { common: true }),
    task("budget", "Set a budget", "Get a warning before you go over it.", ["limit"], { tab: "budgets" })] };
const SETTINGS = { plugin: { id: "s3", name: "S3 buckets", label: "Amazon S3" }, answering: true, problem: null, base: "1", waiting: {}, status: [],
  sections: [{ key: "safety", label: "Safety", fields: [
    { key: "scan", label: "Malware scanning", kind: "toggle", default: false, help: "Checks every new file.", words: ["virus"] },
    { key: "days", label: "Days to keep old files", kind: "number", default: 7, unit: "days" },
    { key: "hook_token", label: "Hook token", kind: "text", default: "" },
    { key: "tell", label: "Whom to tell", kind: "text", default: "" },
  ] }], values: { scan: true, days: 30, hook_token: "made-up-value", tell: "someone@example.com" } };
const BASE: Record<string, Answer> = {
  "/api/v1/plugins": { plugins: [COSTS, S3], registered: [] },
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
  "/api/v1/plugins/s3/settings": SETTINGS,
  "/api/v1/plugins/s3/pages/buckets": { kind: "list", title: "Buckets", rows: [{ key: "b1", title: "dev-sales-raw-001", line: "Sales files", open: "/v1/pages/buckets/b1" }] },
  "/api/v1/plugins/ledger/pages/overview": { kind: "list", title: "Overview", rows: [] },
};
const PAT = { ...ADMIN_ME, person: { id: "pat", name: "Pat" } };

async function box(more: Record<string, Answer> = {}) {
  const calls = mockApi({ ...BASE, ...more });
  openAt("/");
  await within(screen.getByRole("navigation", { name: "Main" })).findByRole("link", { name: "Ledger" });
  act(() => { fireEvent.keyDown(window, { key: "k", ctrlKey: true }); });
  return { calls, input: await screen.findByRole("combobox", { name: "Search tasks, settings, pages and names" }) };
}
const groups = () => screen.queryAllByRole("group").map((g) => document.getElementById(g.getAttribute("aria-labelledby")!)?.textContent);
const names = () => screen.queryAllByRole("option").map((o) => o.getAttribute("aria-label"));
async function type(input: HTMLElement, text: string) { await userEvent.clear(input); await userEvent.type(input, text); }

describe("what is found, and first", () => {
  it.each([["encryption", "Encrypt a bucket with your own key"], ["virus", "Turn on malware scanning"], ["bill", "Find out why the bill went up"], ["old files", "Find old files to delete"],
    ["public", "See who can open a bucket"]])("%s finds its task in the first group", async (word, want) => {
    const { input } = await box();
    await type(input, word);
    await waitFor(() => expect(within(screen.getAllByRole("group")[0]).getAllByRole("option").some((o) => o.getAttribute("aria-label")!.startsWith(want))).toBe(true));
  });

  it("budget finds the pages of that name first, then the task that opens one", async () => {
    const { input } = await box();
    await type(input, "budget");
    await waitFor(() => expect(names().slice(0, 3)).toEqual(["Budget, Settings", "Budgets, Ledger", "Set a budget, Get a warning before you go over it., Ledger"]));
    expect(groups().slice(0, 2)).toEqual(["Pages", "Tasks"]);
  });

  it("dark finds the theme with its value, in the first group", async () => {
    const { input } = await box();
    await type(input, "dark");
    await waitFor(() => expect(groups()[0]).toBe("Settings"));
    expect(names()[0]).toMatch(/^Theme, How the console looks on this computer\., Settings · Appearance, Now: /);
  });

  it("a name that starts with what was typed lifts its group: ledger and Enter opens Ledger, a bucket's name and Enter the bucket", async () => {
    const { input } = await box();
    await type(input, "ledger{Enter}");
    await waitFor(() => expect(window.location.pathname).toBe("/app/p/ledger/overview"));
    act(() => { fireEvent.keyDown(window, { key: "k", ctrlKey: true }); });
    await type(await screen.findByRole("combobox"), "dev-sales{Enter}");
    await waitFor(() => expect(window.location.pathname + window.location.search).toBe("/app/p/s3/buckets?open=b1"));
  });

  it("a task and the request type of the same form are one line, and a task that opens nothing here is left out", async () => {
    const { input } = await box();
    await type(input, "bucket");
    await waitFor(() => expect(groups()).toContain("Tasks"));
    expect(names().filter((n) => n!.startsWith("New bucket"))).toEqual(["New bucket, Make a bucket that follows your rules., Amazon S3"]);
    await type(input, "opens nothing");
    expect(await screen.findByText("Nothing found for “opens nothing”.")).toBeInTheDocument();
  });

  it.each([
    ["a task with the word in its name stands before settings that start with it", "bucket", "Bucket names", ["Pages", "Tasks", "Settings"]],
    ["a setting of exactly that name stays first", "bucket", "Bucket", ["Settings", "Pages", "Tasks"]],
    ["a setting that starts with it stays first where tasks have it only in their words", "virus", "Virus checks", ["Settings", "Tasks"]],
  ])("%s", async (_, word, label, want) => {
    const fields = [{ key: "one", label, kind: "text", default: "" }];
    const { input } = await box({ "/api/v1/plugins/s3/settings": { ...SETTINGS, sections: [{ key: "rules", label: "Rules", fields }], values: {} } });
    await type(input, word);
    await waitFor(() => expect(groups().map((g) => g!.split(",")[0]).filter((g) => g !== "Buckets and servers")).toEqual(want));
  });

  it("the chosen line is the one the box names for a screen reader", async () => {
    const { input } = await box();
    await type(input, "bucket");
    await userEvent.keyboard("{ArrowDown}");
    const picked = document.getElementById(input.getAttribute("aria-activedescendant")!)!;
    expect(picked).toHaveAttribute("aria-selected", "true");
    expect(picked).toBe(screen.getAllByRole("option")[1]);
  });
});

describe("settings", () => {
  it("are asked for only once the box is open; a line says where it is and its value, never a secret's or a person's address", async () => {
    const calls = mockApi(BASE);
    openAt("/");
    await within(screen.getByRole("navigation", { name: "Main" })).findByRole("link", { name: "Ledger" });
    expect(calls.some((c) => c.url.includes("/s3/settings"))).toBe(false);
    act(() => { fireEvent.keyDown(window, { key: "k", ctrlKey: true }); });
    const input = await screen.findByRole("combobox");
    await type(input, "safety");
    await waitFor(() => expect(names()).toEqual(["Malware scanning, Checks every new file., Settings · Amazon S3 · Safety, Now: On", "Days to keep old files, Settings · Amazon S3 · Safety, Now: 30 days",
      "Hook token, Settings · Amazon S3 · Safety", "Whom to tell, Settings · Amazon S3 · Safety"]));
    expect(document.body.textContent).not.toMatch(/made-up-value|someone@/);
  });

  it("a tool that does not answer has its settings here without values", async () => {
    const { input } = await box({ "/api/v1/plugins/s3/settings": { ...SETTINGS, answering: false, values: null } });
    await type(input, "malware scanning");
    await waitFor(() => expect(names()).toContain("Malware scanning, Checks every new file., Settings · Amazon S3 · Safety"));
  });

  it("opening one goes to it, framed and with the focus on it, and changes nothing", async () => {
    const { calls, input } = await box();
    await type(input, "days to keep");
    await userEvent.click(await screen.findByRole("option", { name: /^Days to keep/ }));
    await waitFor(() => expect(document.querySelector("[data-found]")).not.toBeNull());
    const at = document.querySelector<HTMLElement>("[data-found]")!;
    expect(at.dataset.setting).toBe("days");
    expect(document.activeElement).toBe(at);
    expect(window.location.pathname).toBe("/app/settings/tools/s3");
    expect(screen.queryByTestId("sheet")).toBeNull();
    expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
  });

  it("settings that could not be read are named, and one with a page of its own is no failure", async () => {
    const { input } = await box({ "/api/v1/plugins/s3/settings": () => ({ status: 502, body: { error: "no answer" } }) });
    await type(input, "bill");
    expect(await screen.findByText(/Settings \(Amazon S3\)/)).toBeInTheDocument();
  });
});

describe("a tool with only a settings page of its own", () => {
  const glue = (more: object) => ({ "/api/v1/plugins": { plugins: [COSTS, S3, { id: "glue", name: "Glue", version: "1", answering: true, section: { label: "AWS Glue" }, request_types: [],
    tabs: [tab("jobs", "Jobs")], settings: true, settings_page: true, ...more }], registered: [] },
    "/api/v1/plugins/glue/settings": () => ({ status: 404, body: { error: "Glue has no settings." } }) });
  const asked = (calls: { url: string }[], id: string) => calls.filter((c) => c.url === `/api/v1/plugins/${id}/settings`).length;

  it.each([["is not asked for settings, and its page is still found", { only_own_page: true }, 0],
    ["is asked where the tool list does not say so, and its 404 is no failure", {}, 1]])("%s", async (_, more, times) => {
    const { calls, input } = await box(glue(more));
    await type(input, "malware scanning");
    await waitFor(() => expect(names()).toContain("Malware scanning, Checks every new file., Settings · Amazon S3 · Safety, Now: On"));
    expect(asked(calls, "s3")).toBe(1);
    expect(asked(calls, "glue")).toBe(times);
    expect(screen.queryByText(/could not be read/)).toBeNull();
    await type(input, "glue");
    await waitFor(() => expect(names().some((n) => n!.includes("AWS Glue") && n!.includes("Settings"))).toBe(true));
  });
});

describe("a task that opens Why is it slow today", () => {
  const moon = (tabs: object[], page: string) => ({ "/api/v1/plugins": { plugins: [COSTS, { id: "moon", name: "Moon", version: "1", answering: true, section: { label: "Moon" }, request_types: [], tabs,
    tasks: [task("slow", "Find out why queries are slow", "What helps.", ["speed"], { page })] }], registered: [] } });
  const QUERIES = tab("work", "Queries", { kind: "summary", source: "/v1/pages/queries" });

  it("leads to that page", async () => {
    const { input } = await box(moon([QUERIES], "/v1/slow"));
    await type(input, "speed");
    await waitFor(() => expect(names()[0]).toMatch(/^Find out why queries are slow/));
    await type(input, "speed{Enter}");
    await waitFor(() => expect(window.location.pathname).toBe("/app/p/moon/work/slow"));
  });

  it.each([["another site", [QUERIES], "https://example.com/v1/slow"], ["its list", [QUERIES], "/v1/slow/queries"], ["no Queries tab", [tab("other", "Other")], "/v1/slow"]])("is not offered for %s", async (_, tabs, page) => {
    const { input } = await box(moon(tabs, page));
    await type(input, "speed");
    expect(await screen.findByText("Nothing found for “speed”.")).toBeInTheDocument();
  });
});

describe("before anything is typed", () => {
  it("common tasks spread over the tools, the first pages, and what this person opened lately", async () => {
    const { input } = await box();
    await waitFor(() => expect(groups()).toEqual(["Common tasks", "Pages"]));
    expect(names().slice(0, 2)).toEqual(["Find out why the bill went up, Compare this month with the last one., Ledger", "New bucket, Make a bucket that follows your rules., Amazon S3"]);
    await type(input, "set a budget{Enter}");
    await waitFor(() => expect(window.location.pathname).toBe("/app/p/ledger/budgets"));
    act(() => { fireEvent.keyDown(window, { key: "k", ctrlKey: true }); });
    await waitFor(() => expect(groups()[0]).toBe("Opened lately"));
    expect(names()[0]).toMatch(/^Set a budget/);
  });

  it("somebody else at the same browser does not see it, nor what they may not open", async () => {
    localStorage.setItem("tidewater.search.lately", JSON.stringify({ person: "robin", ids: ["task:costs:budget"] }));
    await box({ "/api/v1/me": PAT });
    expect(groups()).not.toContain("Opened lately");
  });

  it("a line opened before that is no longer theirs is not shown", async () => {
    localStorage.setItem("tidewater.search.lately", JSON.stringify({ person: "robin", ids: ["task:s3:gone", "page:/p/ledger/budgets"] }));
    await box();
    await waitFor(() => expect(groups()[0]).toBe("Opened lately"));
    expect(names()[0]).toBe("Budgets, Ledger");
    expect(names()[1]).toMatch(/^Find out why/);
  });
});

describe("a word that is not a page's name", () => {
  it("an admin who types invite finds Add or remove someone", async () => {
    const { input } = await box();
    await type(input, "invite");
    await waitFor(() => expect(names()[0]).toBe("Add or remove someone, You do this in AWS. Tidewater can’t change people or groups there., Settings · People"));
    await type(input, "zebra");
    expect(await screen.findByText("Try another word, for example “cost”, “access” or the name of a bucket.")).toBeInTheDocument();
    expect(screen.queryByText(/only for admins/)).toBeNull();
  });
});

it("a Close button shuts the box, and the foot says what is shown", async () => {
  await box();
  expect(screen.getByText("Shows only what you may open")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("combobox")).toBeNull());
});
