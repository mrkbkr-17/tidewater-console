import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { ApiError } from "@/lib/api";
import { LOST_SAVE, lostWords, noAnswer, NOT_SAVED, unsure } from "@/lib/lost";
import { SIGN_OUT_LOST } from "@/shell/UserCard";

// The network drops while something is being saved: the card says what is known, keeps
// what was typed, and Save again works whether or not the first try arrived. Made-up data.

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const EMPTY = { "/api/v1/plugins": { plugins: [], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] } };

/** The line. "answer": the change arrives and its answer is lost; "last": so, and nothing gets through after it;
 *  "change": it never arrives; "all": nothing gets through. */
type Line = "up" | "answer" | "last" | "change" | "all";
function net(answers: Record<string, Answer>) {
  const calls = mockApi({ ...EMPTY, ...answers });
  const well = globalThis.fetch;
  const line = { is: "up" as Line };
  const drop = () => Promise.reject(new TypeError("Failed to fetch"));
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const change = !!init?.method && init.method !== "GET";
    if (line.is === "all" || (change && line.is === "change")) return drop();
    const r = await well(url, init);
    if (!change || (line.is !== "answer" && line.is !== "last")) return r;
    if (line.is === "last") line.is = "all";
    return drop();
  }));
  return { calls, line, sent: () => calls.filter((c) => c.method === "PUT") };
}
const press = (name: string) => userEvent.click(within(screen.getByTestId("sheet")).getByRole("button", { name }));
const gone = () => waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
const slow = { timeout: 4000 }; // a read that is dropped is asked once more after a second

interface Rule { key: string; rule: string; values: string[]; help: string }
/** The tag rules as the server keeps them: a fingerprint that must match, and no key twice. */
function tags(rules: Rule[]) {
  const store = { rules, base: 1 };
  const doc = () => ({ file: "rules.toml", exists: true, problem: null, base: `b${store.base}`, rules: store.rules });
  return { store, answers: { "/api/v1/settings/tags": () => ({ body: doc() }),
    "PUT /api/v1/settings/tags": (_u: string, b: unknown) => {
      const { rules: to, base } = b as { rules: Rule[]; base: string };
      if (base !== `b${store.base}`) return { status: 409, body: { error: "Someone saved the tag rules after you opened this page." } };
      const twice = to.findIndex((r, i) => to.findIndex((x) => x.key === r.key) < i);
      if (twice >= 0) return { status: 422, body: { error: "Some rules need a change.", fields: { [`rules.${twice}.key`]: "It is there twice." } } };
      store.rules = to; store.base++;
      return { body: doc() };
    } } satisfies Record<string, Answer> };
}
const OWNER: Rule = { key: "Owner", rule: "required", values: [], help: "Who" };
const BASE: Rule[] = [OWNER, { key: "Project", rule: "required", values: [], help: "What it is for" }, { key: "Environment", rule: "required", values: ["dev"], help: "" }];
const STAGE: Rule = { key: "Stage", rule: "required", values: [], help: "Who" };

describe("what counts as no answer", () => {
  it("a dropped line, a proxy's page and garbage do; a refusal does not; a silent tool may have saved it", () => {
    for (const e of [new ApiError(0, "x"), new ApiError(502, "x", {}, "HTTP 502"), new ApiError(200, "x", {}, "HTTP 200, not JSON")]) expect(noAnswer(e)).toBe(true);
    for (const e of [new ApiError(422, "x"), new ApiError(500, "x", {}, "HTTP 500"), new ApiError(504, "Kettle did not answer."), new Error("x")]) expect(noAnswer(e)).toBe(false);
    // The console's own answer about a tool that failed, which it marks: the console is there, and a save is still not known.
    for (const s of [502, 503, 504]) {
      const e = Object.assign(new ApiError(502, "Kettle: something went wrong on its side", {}, `HTTP ${s}`), { about: "tool" as const });
      expect(noAnswer(e)).toBe(false);
      expect(unsure(e)).toBe(true);
      expect(lostWords(e)).toMatch(/^Kettle: something went wrong on its side\. It is not known whether this was saved\./);
    }
    expect(unsure(new ApiError(504, "Kettle did not answer."))).toBe(true);
    expect(unsure(new ApiError(409, "x"))).toBe(false);
    expect(lostWords(new ApiError(504, "Kettle did not answer."))).toMatch(/^Kettle did not answer\. It is not known whether this was saved\./);
    expect(lostWords(new ApiError(0, "x"))).toBe(LOST_SAVE);
  });
});

describe("Settings > Tags", () => {
  async function newRule(key = "team") {
    openAt("/settings/tags");
    await userEvent.click(await screen.findByRole("button", { name: "Add a tag" }));
    await userEvent.type(screen.getByLabelText(/^Name/), key);
  }

  it("saved, but the answer was lost: found there, said as saved, sent once", async () => {
    const t = tags([...BASE, STAGE]);
    const { line, sent } = net(t.answers);
    await newRule();
    line.is = "answer";
    await press("Save");
    await gone();
    expect(screen.getByText("Saved. Every tool offers team this way from now on.")).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "Your tags" })).getByText("team")).toBeInTheDocument();
    expect(sent()).toHaveLength(1);
  });

  it("the change never arrived: not saved, the words stay on the card, and Save again saves it", async () => {
    const t = tags([...BASE, STAGE]);
    const { line } = net(t.answers);
    await newRule();
    line.is = "change";
    await press("Save");
    expect(await screen.findByText(NOT_SAVED)).toHaveAttribute("role", "alert");
    expect(screen.getByLabelText(/^Name/)).toHaveValue("team");
    line.is = "up";
    await press("Save");
    await gone();
    expect(t.store.rules.map((r) => r.key)).toEqual(["Owner", "Project", "Environment", "Stage", "team"]);
  });

  it("saved, then nothing gets through: not known; Save again looks first and does not send it twice", async () => {
    const t = tags([...BASE, STAGE]);
    const { line, sent } = net(t.answers);
    await newRule();
    line.is = "last";
    await press("Save");
    expect(await screen.findByText(LOST_SAVE, {}, slow)).toBeInTheDocument();
    await press("Save");
    expect(await screen.findByText(LOST_SAVE, {}, slow)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Name/)).toHaveValue("team");
    line.is = "up";
    await press("Save");
    await gone();
    expect(sent()).toHaveLength(1);
    expect(screen.queryByText(/somewhere else/)).toBeNull();
  }, 15_000);

  it("typed further after a save that did arrive: one more Save changes that rule, not a second one", async () => {
    const t = tags([...BASE, STAGE]);
    const { line } = net(t.answers);
    await newRule();
    line.is = "last";
    await press("Save");
    await screen.findByText(LOST_SAVE, {}, slow);
    await userEvent.type(screen.getByLabelText(/^What it is for/), "Which team");
    line.is = "up";
    await press("Save");
    await gone();
    expect(t.store.rules).toEqual([...BASE, STAGE, { key: "team", rule: "suggested", values: [], help: "Which team" }]);
  }, 15_000);

  it("someone else's change meanwhile is still said, and nothing of theirs is lost", async () => {
    const t = tags([...BASE, STAGE]);
    const { line, sent } = net(t.answers);
    openAt("/settings/tags");
    await userEvent.click(await screen.findByRole("button", { name: "Edit Stage" }));
    await userEvent.type(screen.getByLabelText(/^What it is for/), " is responsible for it");
    line.is = "all";
    await press("Save");
    await screen.findByText(LOST_SAVE, {}, slow);
    t.store.rules = [...BASE, { ...STAGE, values: ["ana"] }]; t.store.base++;
    line.is = "up";
    await press("Save");
    expect(await screen.findByText(/saved somewhere else/)).toBeInTheDocument();
    expect(sent()).toHaveLength(0);
    await press("Save");
    await gone();
    expect(t.store.rules).toEqual([...BASE, { ...STAGE, values: ["ana"], help: "Who is responsible for it" }]);
  }, 15_000);

  async function removeStage() {
    await userEvent.click(await screen.findByRole("button", { name: "Edit Stage" }));
    await press("Remove from the list");
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Remove Stage from the list?" })).getByRole("button", { name: "Remove Stage from the list" }));
  }
  it("a removal: said on the page until the next try, and removed when only the answer was lost", async () => {
    const t = tags([...BASE, STAGE]);
    const { line } = net(t.answers);
    openAt("/settings/tags");
    await screen.findByRole("button", { name: "Edit Stage" });
    line.is = "change";
    await removeStage();
    expect(await screen.findByText(/nothing was changed\. Try again/)).toHaveAttribute("role", "alert");
    line.is = "all";
    await removeStage();
    expect(await screen.findByText(/can’t tell whether your change was saved/, {}, { timeout: 6000 })).toBeInTheDocument();
    // It looks first, so a change to the list meanwhile does not get in the way.
    t.store.rules = [...BASE, STAGE, { ...STAGE, key: "Shift" }]; t.store.base++;
    line.is = "answer";
    await removeStage();
    expect(await screen.findByText("Stage is off the list. Nothing in AWS changed.")).toBeInTheDocument();
    expect(t.store.rules.map((r) => r.key)).toEqual(["Owner", "Project", "Environment", "Shift"]);
    expect(screen.queryByText(/can’t tell whether/)).toBeNull();
  }, 20_000);
});

describe("Settings > Naming", () => {
  function naming() {
    const store = { pattern: "{scope}-{code}", base: 1 };
    const doc = () => ({ file: "naming.toml", exists: true, problem: null, base: `b${store.base}`, services: [{ service: "s3", label: "S3 bucket", pattern: store.pattern,
      default: "{scope}-{code}", source: "file", fields: ["code", "scope"], chars: "letters", max: 63, help: "", examples: { project: "a", personal: "b" } }] });
    return { store, answers: { "/api/v1/settings/naming": () => ({ body: doc() }), "PUT /api/v1/settings/naming": (_u: string, b: unknown) => {
      if ((b as { base: string }).base !== `b${store.base}`) return { status: 409, body: { error: "Someone saved it." } };
      store.pattern = (b as { patterns: { s3: string } }).patterns.s3; store.base++;
      return { body: doc() };
    } } satisfies Record<string, Answer> };
  }
  async function type(words: string) {
    openAt("/settings/naming");
    await userEvent.click(await screen.findByRole("button", { name: "Edit S3 bucket" }));
    await userEvent.type(screen.getByLabelText("Pattern"), words);
  }

  it("the answer lost, then the line: typed further, one more Save saves the lot", async () => {
    const n = naming();
    const { line, sent } = net(n.answers);
    await type("-x");
    line.is = "last";
    await press("Save");
    await screen.findByText(LOST_SAVE, {}, slow);
    await press("Save");
    await screen.findByText(LOST_SAVE, {}, slow);
    await userEvent.type(screen.getByLabelText("Pattern"), "y");
    line.is = "up";
    await press("Save");
    await gone();
    expect(n.store.pattern).toBe("{scope}-{code}-xy");
    expect(sent()).toHaveLength(2);
  }, 15_000);

  it.each(["at once", "on the next Save"])("only the answer lost: found there %s", async (when) => {
    const n = naming();
    const { line, sent } = net(n.answers);
    await type("-x");
    line.is = when === "at once" ? "answer" : "last";
    await press("Save");
    if (when !== "at once") {
      await screen.findByText(LOST_SAVE, {}, slow);
      line.is = "up";
      await press("Save");
    }
    await gone();
    expect(sent()).toHaveLength(1);
  }, 15_000);
});

describe("Settings > a tool", () => {
  const PLUG = { id: "kettle", name: "Kettle", version: "1", answering: true, section: { label: "Kettle" }, tabs: [], request_types: [], settings: true };
  const API = "/api/v1/plugins/kettle/settings";
  function kettle() {
    const store = { values: { name: "Pot", meter: false } as Record<string, unknown>, waiting: {} as Record<string, string>, answering: true, puts: 0 };
    const doc = () => ({ plugin: { id: "kettle", name: "Kettle", label: "Kettle" }, base: null, status: [], answering: store.answering,
      problem: store.answering ? null : "Kettle is not answering.", waiting: store.waiting, values: store.values,
      sections: [{ key: "main", label: "Main", fields: [{ key: "name", label: "Name", kind: "text" }, { key: "meter", label: "Cloud meter", kind: "toggle", needs_aws: true }] }] });
    return { store, answers: { "/api/v1/plugins": { plugins: [PLUG], registered: [], folder: null }, [API]: () => ({ body: doc() }), [`PUT ${API}`]: (_u: string, b: unknown) => {
      const v = (b as { values: Record<string, unknown> }).values;
      store.puts++;
      store.values = { ...store.values, name: v.name };
      if (v.meter) store.waiting = { meter: "Waits for your yes: On" };
      return { body: doc() };
    } } satisfies Record<string, Answer> };
  }
  async function openMain() {
    openAt("/settings/tools/kettle");
    await userEvent.click(await screen.findByRole("button", { name: "Edit Main" }));
    await userEvent.type(screen.getByLabelText("Name"), " two");
  }

  it("the answer lost: found there, a setting that waits for a yes included", async () => {
    const k = kettle();
    const { line } = net(k.answers);
    await openMain();
    await userEvent.click(screen.getByLabelText("Cloud meter"));
    line.is = "answer";
    await press("Save");
    await gone();
    expect(k.store.puts).toBe(1);
  });

  it("never arrived: kept, and Save again saves it", async () => {
    const k = kettle();
    const { line } = net(k.answers);
    await openMain();
    line.is = "change";
    await press("Save");
    expect(await screen.findByText(NOT_SAVED)).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveValue("Pot two");
    line.is = "up";
    await press("Save");
    await gone();
    expect(k.store.values.name).toBe("Pot two");
  });

  it("the tool itself goes silent: its own words, still not known, then found on the next Save", async () => {
    const k = kettle();
    const save = k.answers[`PUT ${API}`] as (u: string, b: unknown) => { body: unknown };
    net({ ...k.answers, [`PUT ${API}`]: (u: string, b: unknown) => { save(u, b); k.store.answering = false;
      return { status: 504, body: { error: "Kettle did not answer in time." } }; } });
    await openMain();
    await press("Save");
    expect(await screen.findByText(/^Kettle did not answer in time\. It is not known whether this was saved/)).toBeInTheDocument();
    await press("Save");
    expect(await screen.findByText(/^Kettle is not answering\. It is not known/)).toBeInTheDocument();
    k.store.answering = true;
    await press("Save");
    await gone();
    expect(k.store.puts).toBe(1);
  });

  // A failure of the tool's own on the save: the console answers 502 with its own sentence and the
  // tool's code and words under Details, as tests/test_many_tabs.py holds for the server. The card is drawn through it.
  const BROKE = { status: 502, body: { error: "Kettle: something went wrong on its side", about: "tool", details: "HTTP 500: disk full" } };
  const asked = (calls: { url: string }[]) => calls.filter((c) => c.url.startsWith("/api/v1/me")).length;

  it("the tool fails on the save and cannot be read after it: the console's words about it, not 'could not reach the console'", async () => {
    const k = kettle();
    const save = k.answers[`PUT ${API}`] as (u: string, b: unknown) => { body: unknown };
    const { calls, sent } = net({ ...k.answers, [`PUT ${API}`]: (u: string, b: unknown) => { save(u, b); k.store.answering = false; return BROKE; } });
    await openMain();
    const before = asked(calls);
    await press("Save");
    const said = await screen.findByText(/^Kettle: something went wrong on its side\. It is not known whether this was saved\./);
    expect(said).toHaveTextContent(/press Save again/);
    const sheet = within(screen.getByTestId("sheet"));
    expect(sheet.getByText(said.textContent!)).toBe(said);          // on the card, not in a toast that goes away
    expect(screen.queryByText(LOST_SAVE)).toBeNull();
    expect(screen.queryByText(/try again in a minute/)).toBeNull();
    expect(screen.queryByText(/disk full/)).toBeNull();              // the tool's own words stay out of the sentence
    expect(screen.getByLabelText("Name")).toHaveValue("Pot two");
    expect(asked(calls)).toBe(before);                               // the console answered: nobody asks whether it is there
    // The tool is back and had kept the save: the next Save finds it and sends nothing again.
    k.store.answering = true;
    await press("Save");
    await gone();
    expect(sent()).toHaveLength(1);
    expect(k.store.values.name).toBe("Pot two");
  });

  it.each(["kept nothing", "kept it"])("the tool fails on the save and can be read after it: %s", async (what) => {
    const k = kettle();
    const save = k.answers[`PUT ${API}`] as (u: string, b: unknown) => { body: unknown };
    let broken = true;
    const { sent } = net({ ...k.answers, [`PUT ${API}`]: (u: string, b: unknown) => {
      if (!broken) return save(u, b);
      if (what === "kept it") save(u, b);
      return BROKE;
    } });
    await openMain();
    await press("Save");
    if (what === "kept it") {
      // What was sent is there: it was saved, whatever the tool answered.
      expect(await screen.findByText("Saved.")).toBeInTheDocument();
      await gone();
    } else {
      // Read and not there: said as not saved, what was typed is kept, and Save again sends it once more.
      expect(await screen.findByText(NOT_SAVED)).toBeInTheDocument();
      expect(screen.queryByText(/not known whether this was saved/)).toBeNull();
      expect(screen.getByLabelText("Name")).toHaveValue("Pot two");
      broken = false;
      await press("Save");
      await gone();
    }
    expect(sent()).toHaveLength(what === "kept it" ? 1 : 2);
    expect(k.store.values.name).toBe("Pot two");
  });

  it("typed further after a save that did arrive: one more Save", async () => {
    const k = kettle();
    const { line } = net(k.answers);
    await openMain();
    line.is = "last";
    await press("Save");
    await screen.findByText(LOST_SAVE, {}, slow);
    await userEvent.type(screen.getByLabelText("Name"), " three");
    line.is = "up";
    await press("Save");
    await gone();
    expect(k.store.values.name).toBe("Pot two three");
  }, 15_000);
});

describe("Settings > Updates", () => {
  const VIEW = { check: "daily", channel: "stable", sample: false, running: { set: "1", channel: "stable" }, console: "0.1.0", problem: null, checked_at: 1, reached: true, why: "",
    offer: { set: "2", channel: "stable", security: false, needs_first: null, parts: [] }, command: "" };

  it("a choice: saved when only the answer was lost, else what is known", async () => {
    let channel = "stable";
    const { line } = net({ "/api/v1/updates": () => ({ body: { ...VIEW, channel } }),
      "PUT /api/v1/settings/updates": (_u: string, b: unknown) => { channel = (b as { channel: string }).channel; return { body: { ...VIEW, channel } }; } });
    openAt("/settings/updates");
    const edge = await screen.findByRole("radio", { name: /^Edge/ });
    line.is = "change";
    await userEvent.click(edge);
    expect(await screen.findByText(/this is not saved\. Pick it again/)).toBeInTheDocument();
    expect(edge).toHaveAttribute("aria-checked", "false");
    line.is = "answer";
    await userEvent.click(edge);
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    expect(edge).toHaveAttribute("aria-checked", "true");
    line.is = "all";
    await userEvent.click(screen.getByRole("radio", { name: /^Stable/ }));
    expect(await screen.findByText(/not known whether this was saved/, {}, slow)).toBeInTheDocument();
  }, 15_000);
});

describe("sign out and the made-up people", () => {
  it("Sign out that did not get through says the person may still be signed in, until it works", async () => {
    const go = vi.spyOn(window.location, "assign").mockImplementation(() => {});
    const { line } = net({ "POST /signin/sign-out": { signed_out: true, next: "/signin/signed-out" } });
    openAt("/");
    const out = (await screen.findAllByRole("button", { name: "Sign out" }))[0];
    line.is = "answer";
    await userEvent.click(out);
    expect(await screen.findByText(SIGN_OUT_LOST)).toHaveAttribute("role", "alert");
    expect(go).not.toHaveBeenCalled();
    line.is = "up";
    await userEvent.click(out);
    await waitFor(() => expect(go).toHaveBeenCalledWith("/signin/signed-out"));
  });
});
