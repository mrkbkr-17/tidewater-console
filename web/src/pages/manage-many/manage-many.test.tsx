import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";

// Managing some or all of the buckets that are there: the two cards in a tool's settings, the list, the form, Check and the result, with S3's
// answers as docs/manage-many.md in tidewater-s3 writes them. Made-up data.

afterEach(() => vi.unstubAllGlobals());
const API = "/api/v1/plugins/s3", MANY = `${API}/manage-many`;
const FORM = { kind: "form", title: "x", fields: [{ key: "owner", label: "Owner", kind: "choice", required: true, choices: ["alex-rivera", "sam-lee"], default: "alex-rivera" },
  { key: "environment", label: "Environment", kind: "choice", required: true, choices: ["dev", "qa", "prod"] }] };
const LATER = { mode: "choose", since: null, answers: null, may: true, why: null, last: null, form: FORM };
const CARDS = { state: "ok", managed: 12, can_choose: 280, cannot: 8, run: null, later: LATER };
const page = (rows: unknown[], total = rows.length, n = 1, pages = 1) => ({ total, page: n, pages, from: 1, to: rows.length, rows });
const row = (bucket: string) => ({ bucket, region: "us-east-1", made: "June 2021" });
const NAMES = ["crm-exports", "crm-logs", "web-logs"];
const list = (url: string) => {
  const p = new URL(url, "http://x").searchParams, q = p.get("q") ?? "";
  const rows = p.get("filter") === "cant" ? [{ ...row("network-state"), reason: "tool", why: "Another tool manages it: terraform",
    help: { title: "Another tool manages this bucket", line: "Its ManagedBy tag says terraform.", steps: ["Leave it with terraform."] } }]
    : p.get("page") === "2" ? [row("zoo-files")] : NAMES.filter((x) => x.includes(q)).map(row);
  return { body: { state: "ok", counts: { off: 280, cant: 8 }, ...page(rows, q ? rows.length : 280, Number(p.get("page") ?? 1), q ? 1 : 14) } };
};
const ready = (plan: string, count: number, more: object = {}) => ({ plan, state: "ready", read: { done: count, of: count }, all: false, count,
  tags: [{ key: "Owner", value: "alex-rivera", added: count - 1, kept: 1 }], own_tags: [{ key: "ManagedBy", value: "tidewater-s3" }], cost: { text: "Cost: about 2 cents a month." },
  buckets: page(NAMES.slice(0, count).map((b) => ({ bucket: b, region: "us-east-1", adds: ["Owner"], keeps: [{ key: "Project", value: "app" }] }))),
  left_out: { total: 1, groups: [{ reason: "full", why: "A bucket can have 50 tags.", count: 1, buckets: ["photo-uploads"] }] }, ...more });
const run = (state: string, more: object = {}) => ({ run: "p1", state, of: 3, done: 3, failed: 0, waiting: 0, again: 0, unsure: false, all: false, message: null, later: "choose", problems: page([]), ...more });
const at = (more: Record<string, Answer>) => mockApi({ "/api/v1/me": ADMIN_ME, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] },
  "/api/v1/plugins": { plugins: [{ id: "s3", name: "Tidewater S3", state: "on", section: { label: "S3" }, settings: true, request_types: [], tabs: [] }] },
  [`${API}/settings`]: { plugin: { id: "s3", name: "Tidewater S3", label: "S3" }, sections: [], values: {}, waiting: {}, status: [], base: "b", problem: null, answering: true },
  [MANY]: CARDS, [`${MANY}/list`]: list, ...more });
const sent = (calls: ReturnType<typeof at>, path: string, method = "POST") => calls.filter((c) => c.method === method && c.url === MANY + path).map((c) => c.body);

it("Settings shows the two cards, and none for a tool that has no such pages", async () => {
  at({});
  const one = openAt("/settings/tools/s3");
  expect(await screen.findByRole("link", { name: "Manage all 280 buckets" })).toHaveAttribute("href", "/app/settings/tools/s3/manage/form?all=1");
  expect(screen.getByRole("link", { name: "See why" })).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: /I choose them myself/ })).toBeChecked();
  one.unmount();
  at({ [MANY]: { state: "none" } });
  openAt("/settings/tools/s3");
  expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText("Buckets you already have")).toBeNull());
});

it("buckets made later: the other choice asks the same tags, and a refusal stands at its field", async () => {
  let answer: { status?: number; body: unknown } = { status: 422, body: { error: "S3: no", fields: { environment: "Pick an environment." } } };
  const calls = at({ [`PUT ${MANY}/later`]: () => answer });
  openAt("/settings/tools/s3");
  await userEvent.click(await screen.findByRole("radio", { name: /Tidewater manages them by itself/ }));
  await userEvent.click(screen.getByRole("radio", { name: "prod" }));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText(/Pick an environment/i)).toBeInTheDocument();
  answer = { body: { ...LATER, mode: "manage", since: "2026-12-28T01:00:00Z", answers: { owner: "alex-rivera", environment: "prod" } } };
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("Saved. Tidewater manages later buckets by itself.")).toBeInTheDocument();
  expect(sent(calls, "/later", "PUT").at(-1)).toEqual({ mode: "manage", fields: { owner: "alex-rivera", environment: "prod" } });
});

it("ticks stay when the page and the search change, and go to the form as names", async () => {
  const calls = at({ [`POST ${MANY}/form`]: { count: 2, all: false, one: null, form: FORM } });
  openAt("/settings/tools/s3/manage");
  await userEvent.click(await screen.findByRole("checkbox", { name: "Choose crm-logs" }));
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  await userEvent.click(await screen.findByRole("checkbox", { name: "Choose zoo-files" }));
  await userEvent.type(screen.getByRole("searchbox", { name: "Search name, region or tag" }), "crm");
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "Choose crm-logs" })).toBeChecked());
  expect(screen.getByText("2 buckets chosen")).toBeInTheDocument();
  // It would lose zoo-files, so it isn't offered.
  expect(screen.queryByRole("button", { name: /Choose all/ })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Manage 2 buckets" }));
  expect(await screen.findByRole("button", { name: "Next: check the changes" })).toBeInTheDocument();
  expect(sent(calls, "/form")).toEqual([{ pick: { ids: ["crm-logs", "zoo-files"] } }]);
});

it("all that match goes as the search and what was unticked", async () => {
  const calls = at({ [`POST ${MANY}/form`]: { count: 1, all: false, one: null, form: FORM } });
  openAt("/settings/tools/s3/manage?search=crm");
  await userEvent.click(await screen.findByRole("checkbox", { name: "Choose crm-logs" }));
  await userEvent.click(screen.getByRole("button", { name: "Choose all 2 that match “crm”" }));
  await userEvent.click(screen.getByRole("checkbox", { name: "Choose crm-logs" }));
  await userEvent.click(screen.getByRole("button", { name: "Manage 1 bucket" }));
  await waitFor(() => expect(sent(calls, "/form")).toEqual([{ pick: { all: { q: "crm" }, except: ["crm-logs"] } }]));
});

it("what can't be chosen says why, with no tick, and what you can do", async () => {
  at({});
  openAt("/settings/tools/s3/manage?show=cant");
  await userEvent.click(await screen.findByRole("button", { name: "What you can do: network-state" }));
  expect(within(await screen.findByTestId("sheet")).getByText("Leave it with terraform.")).toBeInTheDocument();
  expect(screen.queryByRole("checkbox")).toBeNull();
});

it("exactly one bucket opens the form it has had all along", async () => {
  const calls = at({ [`POST ${MANY}/form`]: { count: 1, all: false, one: { bucket: "crm-logs", form: "/v1/forms/s3_bucket_adopt?bucket=crm-logs" } },
    [`${API}/forms/s3_bucket_adopt`]: { contract: "v1", ...FORM, title: "Manage a bucket you already have", submit: { label: "Show the plan", plan: { type: "s3" } } } });
  openAt("/settings/tools/s3/manage");
  await userEvent.click(await screen.findByRole("checkbox", { name: "Choose crm-logs" }));
  await userEvent.click(screen.getByRole("button", { name: "Manage 1 bucket" }));
  expect(await screen.findByTestId("sheet")).toBeInTheDocument();
  await waitFor(() => expect(calls.some((c) => c.url.startsWith(`${API}/forms/s3_bucket_adopt?bucket=crm-logs`))).toBe(true));
});

it("the form, Check, leave one out, and start: pressed twice it is sent once, with the number the button showed", async () => {
  const calls = at({ [`POST ${MANY}/form`]: { count: 280, all: true, one: null, form: FORM }, [`POST ${MANY}/plan`]: { plan: "p1", state: "reading", read: { done: 0, of: 3 } },
    [`${MANY}/plan/p1`]: ready("p1", 3), [`POST ${MANY}/plan/p1/leave-out`]: ready("p2", 2), [`${MANY}/plan/p2`]: ready("p2", 2),
    [`POST ${MANY}/run`]: run("running", { done: 1 }), [`${MANY}/run`]: run("running", { done: 1 }) });
  openAt("/settings/tools/s3/manage/form?all=1");
  await userEvent.click(await screen.findByRole("radio", { name: "prod" }));
  await userEvent.click(screen.getByRole("button", { name: "Next: check the changes" }));
  expect(await screen.findByRole("heading", { name: "Check before Tidewater manages 3 buckets" })).toBeInTheDocument();
  expect(sent(calls, "/plan")).toEqual([{ pick: { all: { q: "" }, except: [] }, fields: { owner: "alex-rivera", environment: "prod" } }]);
  expect(screen.getByText("Added to 2 buckets. 1 bucket keeps the one it has.")).toBeInTheDocument();
  // What is left out stands first, above the tags.
  const cards = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
  expect(cards.slice(0, 2)).toEqual(["1 bucket is left out", "Tags that are added"]);
  expect(screen.getByText("photo-uploads")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Leave out web-logs" }));
  const go = await screen.findByRole("button", { name: "Manage 2 buckets" });
  await userEvent.dblClick(go);
  expect(await screen.findByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  expect(sent(calls, "/run")).toEqual([{ plan: "p2", count: 2 }]);
});

it("the result says which failed, and Try again sends the same run", async () => {
  const failed = run("done", { done: 1, failed: 2, again: 1, problems: page([{ bucket: "crm-logs", why: "Tidewater doesn’t have permission", what: "Ask.", again: false },
    { bucket: "web-logs", why: "AWS didn’t answer in time", what: "Try again.", again: true }]) });
  const calls = at({ [`${MANY}/run`]: failed, [`POST ${MANY}/run/again`]: run("done") });
  openAt("/settings/tools/s3/manage/run");
  expect(await screen.findByRole("heading", { name: "Tidewater now manages 1 of these 3 buckets" })).toBeInTheDocument();
  expect(screen.getByText("Nothing changed on them")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Try it again" }));
  expect(await screen.findByRole("heading", { name: "Tidewater now manages these 3 buckets" })).toBeInTheDocument();
  expect(sent(calls, "/run/again")).toEqual([{ run: "p1" }]);
});

const LEFT = { total: 1, groups: [{ reason: "full", why: "A bucket can have 50 tags.", count: 1, buckets: ["photo-uploads"] }] };
const heads = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);

const NOTES = [{ bucket: "photo-uploads", region: "us-east-1", managed: false, reason: "Its Owner tag is empty.", alone: true },
  { bucket: "app-logs", region: "eu-west-1", managed: true, reason: "Owner doesn’t follow the naming rule" },
  ...["a", "b", "c", "d"].map((x) => ({ bucket: `state-${x}`, region: "us-east-1", managed: false, reason: "Another tool manages it: terraform" }))];
const notesOf = (some: typeof NOTES) => (url: string) => {
  const q = new URL(url, "http://x").searchParams.get("q") ?? "", rows = some.filter((r) => `${r.bucket} ${r.region} ${r.reason}`.includes(q));
  return { body: { state: "ok", q, all: some.length, ...page(rows), file: { source: "/v1/pages/manage-many/notes", name: "tidewater-buckets", whole: true } } };
};
const ALONE = { [`POST ${MANY}/form`]: { count: 1, all: false, one: { bucket: "photo-uploads", form: "/v1/forms/s3_bucket_adopt?bucket=photo-uploads" } },
  [`${API}/forms/s3_bucket_adopt`]: { contract: "v1", ...FORM, title: "Manage a bucket you already have", submit: { label: "Show the plan", plan: { type: "s3" } } } };

it("the result has the table of the buckets to know about as its last card, and one can be chosen on its own", async () => {
  const calls = at({ [`${MANY}/run`]: run("done", { of: 1, done: 1, left_out: LEFT }), [`${MANY}/notes`]: notesOf(NOTES.slice(0, 2)), ...ALONE });
  openAt("/settings/tools/s3/manage/run");
  expect(await screen.findByRole("heading", { name: "Tidewater now manages 1 of these 2 buckets" })).toBeInTheDocument();
  expect(await screen.findByRole("heading", { name: "Buckets to know about" })).toBeInTheDocument();
  expect(heads()).toEqual(["Its tags are saved", "Buckets to know about"]);
  expect(screen.getByRole("button", { name: "Download as CSV" })).toBeEnabled();
  expect(screen.queryByRole("searchbox")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Choose it on its own: photo-uploads" }));
  expect(await screen.findByTestId("sheet")).toBeInTheDocument();
  expect(sent(calls, "/form")).toEqual([{ pick: { ids: ["photo-uploads"] } }]);
});

it("while a run goes on, the buckets to know about are not read", async () => {
  const calls = at({ [`${MANY}/run`]: run("running", { done: 1 }), [`${MANY}/notes`]: notesOf(NOTES) });
  openAt("/settings/tools/s3/manage/run");
  expect(await screen.findByRole("progressbar")).toBeInTheDocument();
  expect(calls.some((c) => c.url.startsWith(`${MANY}/notes`))).toBe(false);
});

it.each([["no rows", notesOf([])], ["an older tool", { status: 404, body: { error: "No such page." } }]])("the result has no table with %s, and no error", async (_, notes) => {
  const calls = at({ [`${MANY}/run`]: run("done"), [`${MANY}/notes`]: typeof notes === "function" ? notes : () => notes });
  openAt("/settings/tools/s3/manage/run");
  expect(await screen.findByRole("heading", { name: "Tidewater now manages these 3 buckets" })).toBeInTheDocument();
  await waitFor(() => expect(calls.some((c) => c.url.startsWith(`${MANY}/notes`))).toBe(true));
  expect(heads()).toEqual(["Their tags are saved"]);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("the page of the buckets to know about: each with its reason, a search, and a file that always holds every row", async () => {
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const calls = at({ [`${MANY}/notes`]: notesOf(NOTES), [`${API}/list-file/manage-many/notes`]: { text: "Bucket,Region,Managed,Reason\n", rows: 6, after: null, total: 6, read_at: "2026-12-29T05:00:00Z" } });
  openAt("/settings/tools/s3/manage/notes");
  expect(await screen.findByRole("heading", { name: "6 buckets" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1, name: "Buckets to know about" })).toBeInTheDocument();
  expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Bucket", "Region", "Managed", "Reason"]);
  expect(within(screen.getByText("app-logs").closest("tr")!).getByText("Yes")).toBeInTheDocument();
  expect(screen.getAllByText("Choose it on its own")).toHaveLength(1);
  await userEvent.type(screen.getByRole("searchbox", { name: "Search name, region or reason" }), "naming");
  await waitFor(() => expect(screen.queryByText("photo-uploads")).toBeNull());
  expect(screen.getByText("app-logs")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Download as CSV" }));
  await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
  expect(calls.filter((c) => c.url.includes("/list-file/")).map((c) => c.url)).toEqual([`${API}/list-file/manage-many/notes`]);
  click.mockRestore();
});

it("Settings leads to the buckets to know about, only when there are some", async () => {
  at({ [MANY]: { ...CARDS, notes: 25 } });
  const one = openAt("/settings/tools/s3");
  expect(await screen.findByText("Buckets to know about: 25")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "See the table" })).toHaveAttribute("href", "/app/settings/tools/s3/manage/notes");
  one.unmount();
  at({});
  openAt("/settings/tools/s3");
  expect(await screen.findByText("Buckets you already have")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "See the table" })).toBeNull();
});

it.each([["none left out", { left_out: { total: 0, groups: [] } }], ["a tool that doesn't say", {}]])("the result is as before with %s", async (_, more) => {
  at({ [`${MANY}/run`]: run("done", more) });
  openAt("/settings/tools/s3/manage/run");
  expect(await screen.findByRole("heading", { name: "Tidewater now manages these 3 buckets" })).toBeInTheDocument();
  expect(heads()).toEqual(["Their tags are saved"]);
});

it("one that failed has its card, and one that was left out counts in the title", async () => {
  at({ [`${MANY}/run`]: run("done", { of: 2, done: 1, failed: 1, again: 1, left_out: LEFT, problems: page([{ bucket: "web-logs", why: "AWS didn’t answer in time", again: true }]) }) });
  openAt("/settings/tools/s3/manage/run");
  expect(await screen.findByRole("heading", { name: "Tidewater now manages 1 of these 3 buckets" })).toBeInTheDocument();
  expect(heads()).toEqual(["1 bucket isn’t managed yet", "The other 1 bucket"]);
  expect(screen.getByRole("button", { name: "Try it again" })).toBeInTheDocument();
});

it("Look again has the tool look for buckets now, and says so until it has", async () => {
  let now: object = { ...CARDS, state: "never", check: { may: true, running: false } };
  const calls = at({ [MANY]: () => ({ body: now }), [`POST ${MANY}/check`]: () => { now = { ...now, check: { may: true, running: true } }; return { body: now }; } });
  openAt("/settings/tools/s3");
  await userEvent.click(await screen.findByRole("button", { name: "Look again" }));
  expect(await screen.findByRole("button", { name: "Checking…" })).toBeDisabled();
  expect(sent(calls, "/check")).toEqual([{}]);
});

it("a tool that may only look says what to change first, and offers nothing to press", async () => {
  at({ [MANY]: { ...CARDS, state: "view", later: null, check: { may: false, running: false } } });
  openAt("/settings/tools/s3");
  expect(await screen.findByText("To take over buckets you already have, change what Tidewater may do to Manage.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Look again" })).toBeNull();
  expect(screen.queryByText("Buckets made later outside Tidewater")).toBeNull();
});
