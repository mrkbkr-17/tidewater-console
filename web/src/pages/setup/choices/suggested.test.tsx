import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { toolsStandIn } from "@/pages/setup/tools/stand-in";
import type { Choices, Each } from "./state";

// The first setup's suggested choices: under each ticked tool, and on "Check your choices". The server is made up
// (tests/test_setup_choices.py has the real one); nothing here is AWS.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });
const CHOICES = "/api/v1/setup/choices", line = (title: string) => ({ title, text: "" });
const level = (value: string, title: string, suggested = false) => ({ value, title, text: `About ${value}.`, allows: "", suggested, lead: `Lead ${value}.`, list: [{ name: `List ${value}`, text: "" }] });
const fact = (id: string, name: string, levels: unknown[]) => ({ id, name, line: "", levels, can: [line("Can")], cant: [line("Can’t")], never: [{ name: "Act by itself", text: "" }], region: { question: "", lead: "" } });
const FACTS = [{ ...fact("s3", "Amazon S3", [level("manage", "Manage", true)]), never: undefined }, fact("ec2", "Amazon EC2", [level("look", "View"), level("basic", "Operate", true), level("all", "Everything")]),
  fact("ledger", "Ledger", [level("look", "a"), level("budget", "b"), level("both", "c")])];

function server(start: Partial<Choices> = {}, refuse?: string, check: (each: Record<string, Each>) => Record<string, string> = () => ({})) {
  const kept: Choices = { v: 1, mark: "1", admin: "admin", tools: [], signin: "admin", each: {}, confirmed: null, begun: false, ...start }, sent: unknown[] = [];
  mockApi({ ...toolsStandIn({ entered: null }).answers, "/api/v1/setup/aws-account": { number: "444455556666" }, "/api/v1/plugins": { plugins: [], registered: [] }, "/api/v1/setup/steps": { phase: "done", steps: [], pending: 0, waiting: [] }, "/api/v1/setup/place": { v: 1, kept: null },
    "/api/v1/signin-choice": { choice: null, aws_ready: false, on: false, from_settings: false, problem: "", next: "/app/first-run#start", first_setup: true },
    "/api/v1/setup/tool-facts": { tools: FACTS }, "/api/v1/setup/tool-install": { here: true, running: false, tools: FACTS.map(({ id, name }) => ({ id, name, package: "tidewater-" + id, state: "available" })) },
    [CHOICES]: () => ({ body: kept }), ["PATCH " + CHOICES]: (_u: string, b: unknown) => {
      if (refuse) return { status: 409, body: { error: refuse, why: "on" } };
      const wrong = check((b as Partial<Choices>).each ?? {});
      if (Object.keys(wrong).length) return { status: 422, body: { error: "Something you wrote needs a look. Nothing was made.", fields: wrong } };
      sent.push(b);
      const { each = {}, ...rest } = b as Partial<Choices>;
      Object.assign(kept, rest, { begun: true, confirmed: null, mark: kept.mark + "1" });
      kept.each = Object.fromEntries(kept.tools.map((id) => [id, { ...{ level: null, region: null, account: null, on: false }, ...kept.each[id], ...each[id] } as Each]));
      return { body: kept };
    } });
  return { kept, sent };
}
const title = (name: string) => screen.findByRole("heading", { level: 1, name });
const press = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));
const tick = async (name: string) => userEvent.click(await screen.findByRole("checkbox", { name }));
const card = () => within(screen.getByRole("dialog"));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pick = (tool: string, name: string) => userEvent.click(within(screen.getByRole("radiogroup", { name: `What may Tidewater do with ${tool}?` })).getByRole("radio", { name }));
const WHICH = "What do you want to set up?", NEXT = "Next: check your choices";
const gone = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const one = (level: string, more: Partial<Each> = {}): Each => ({ level, region: "us-east-1", account: null, on: false, ...more });
const TWO = { tools: ["s3", "ec2"], signin: "admin" as const, begun: true, each: { s3: one("manage"), ec2: one("basic") } };

it("S3, EC2 and Ledger reach Check your choices from one page, as suggested or as changed there", async () => {
  const { sent } = server();
  openAt("/first-run", true);
  await title(WHICH);
  await tick("Amazon S3");
  await tick("Amazon EC2");
  expect(screen.getByRole("radio", { name: "Operate" })).toBeChecked();
  await pick("Amazon EC2", "View");
  await tick("Ledger");
  expect(screen.queryByLabelText("Your monthly budget, in US dollars")).toBeNull();
  await tick("Get budget warnings, free");
  type("Your monthly budget, in US dollars", "50");
  await press(NEXT);
  expect(sent).toEqual([]);   // nobody to warn yet
  type("Who gets the warnings", "alex@example.com");
  await press(NEXT);
  await title("Check your choices");
  expect(sent).toEqual([{ tools: ["s3", "ec2", "ledger"], each: { s3: { level: "manage", region: "us-east-1" }, ec2: { level: "look", region: "us-east-1" },
    ledger: { level: "budget", region: "us-east-1", budget: { amount: "50", emails: ["alex@example.com"] } } } }]);
  expect(document.body).toHaveTextContent("Budget warnings at $50 a month.");
});

it("Redshift's tick is off, and is kept from the page", async () => {
  const red = { ...fact("redshift", "Amazon Redshift", [level("look", "View"), level("basic", "Operate", true)]), makes: true };
  FACTS.push(red);
  try {
    const { sent } = server();
    openAt("/first-run", true);
    await tick("Amazon Redshift");
    expect(screen.getByRole("checkbox", { name: "Also let it make a warehouse" })).not.toBeChecked();
    await tick("Also let it make a warehouse");
    await press(NEXT);
    await title("Check your choices");
    expect(sent).toEqual([{ tools: ["redshift"], each: { redshift: { level: "basic", make: true, region: "us-east-1" } } }]);
  } finally { FACTS.splice(FACTS.indexOf(red), 1); }
});

// Two stand-in tools, neither known to any page: one level asks for folders, one has a tick.
const ask = (key: string, kind: string, label: string, required = false) => ({ key, kind, label, line: `About ${key}.`, required, ...(kind === "list" ? { max: 3, placeholder: "" } : {}) });
const HARBOR = fact("harbor", "Harbor", [level("look", "View"), { ...level("query", "Operate", true), asks: [ask("folders", "list", "Folders it may read", true), ask("keys", "list", "Your own keys")] }]);
const LANTERN = fact("lantern", "Lantern", [{ ...level("look", "View", true), asks: [ask("messages", "toggle", "Also show the last message")] }]);
async function withTool(tool: typeof HARBOR, run: () => Promise<void>) { FACTS.push(tool); try { await run(); } finally { FACTS.splice(FACTS.indexOf(tool), 1); } }
const NEEDED = "Write at least one.", folders = (each: Record<string, Each>) => each.harbor?.answers?.folders as string[] | undefined;
const needed = (each: Record<string, Each>): Record<string, string> => (each.harbor && !folders(each)?.length ? { "each.harbor.answers.folders": NEEDED } : {});

it("a tool that asks for folders: only under the level that asks, a missing one is said at its box, and they stand on Check your choices", () => withTool(HARBOR, async () => {
  const { sent } = server({}, undefined, needed);
  openAt("/first-run", true);
  await tick("Harbor");
  await pick("Harbor", "View");
  expect(screen.queryByLabelText("Folders it may read")).toBeNull();
  await pick("Harbor", "Operate");
  expect(screen.getByLabelText("Your own keys (optional)")).toBeVisible();
  await press(NEXT);
  expect(await screen.findByText(NEEDED)).toBeVisible();
  expect(screen.getByLabelText("Folders it may read")).toHaveFocus();
  expect(sent).toEqual([]);
  type("Folders it may read", "s3://made-up/sales/\n\n s3://made-up/web/ ");
  expect(screen.queryByText(NEEDED)).toBeNull();
  await press(NEXT);
  await title("Check your choices");
  expect(sent).toEqual([{ tools: ["harbor"], each: { harbor: { level: "query", region: "us-east-1", answers: { folders: ["s3://made-up/sales/", "s3://made-up/web/"], keys: [] } } } }]);
  expect(document.body).toHaveTextContent("Folders it may read: s3://made-up/sales/, s3://made-up/web/");
}));

it("a folder the tool refused leads back to its box, with what was written", () => withTool(HARBOR, async () => {
  server({ tools: ["harbor"], signin: "admin", begun: true, confirmed: "2026-12-27T20:00:00Z", each: { harbor: one("query", { answers: { folders: ["s3://made-up"], keys: [] }, problems: { folders: "Write a folder after the bucket." } }) } });
  openAt("/first-run");
  await title(WHICH);
  expect(await screen.findByText("Write a folder after the bucket.")).toBeVisible();
  expect(screen.getByLabelText("Folders it may read")).toHaveValue("s3://made-up");
}));

it("a tick that a tool asks for is off, and goes with the choice", () => withTool(LANTERN, async () => {
  const { sent } = server();
  openAt("/first-run", true);
  await tick("Lantern");
  expect(screen.getByRole("checkbox", { name: "Also show the last message" })).not.toBeChecked();
  await tick("Also show the last message");
  await press(NEXT);
  await title("Check your choices");
  expect(sent).toEqual([{ tools: ["lantern"], each: { lantern: { level: "look", region: "us-east-1", answers: { messages: true } } } }]);
  expect(document.body).toHaveTextContent("Also show the last message: yes");
}));

it("a tool that is added later asks for its folders on its own page", () => withTool(HARBOR, async () => {
  const { sent } = server({ tools: ["harbor"], signin: "admin", begun: true, later: true, each: { harbor: { level: null, region: null, account: null, on: false } } }, undefined, needed);
  openAt("/first-run");
  await title("What may Tidewater do with Harbor?");
  type("Folders it may read", "s3://made-up/sales/");
  await press("Next: check your choice");
  await title("Check your choice");
  expect(sent).toEqual([{ each: { harbor: { level: "query", region: "us-east-1", answers: { folders: ["s3://made-up/sales/"], keys: [] } } } }]);
}));

it("Ledger without an answer does not go on", async () => {
  const { sent } = server();
  openAt("/first-run", true);
  await tick("Ledger");
  const next = screen.getByRole("button", { name: NEXT });
  if (!(next as HTMLButtonElement).disabled) await userEvent.click(next);
  expect(sent).toEqual([]);
  expect(screen.getByRole("heading", { level: 1, name: WHICH })).toBeVisible();
});

it("Change on Tools comes back to Check your choices, with what was chosen", async () => {
  const { sent } = server({ ...TWO, each: { s3: one("manage", { region: "eu-west-1" }), ec2: one("look", { region: "eu-west-1" }) } });
  openAt("/first-run");
  await press("Change: Tools");
  await title(WHICH);
  expect(screen.getByRole("radio", { name: "View" })).toBeChecked();
  await tick("Amazon S3");
  await press(NEXT);
  await title("Check your choices");
  expect(sent).toEqual([{ tools: ["ec2"], each: { ec2: { level: "look", region: "eu-west-1" } } }]);
});

it("the region changes on its card: the × changes nothing, a refusal is said there, and a setup file that was used keeps it", async () => {
  const { sent } = server(TWO);
  openAt("/first-run");
  await press("Change: Region");
  await userEvent.selectOptions(card().getByRole("combobox"), "eu-west-1");
  await userEvent.click(card().getByRole("button", { name: "Close" }));
  await gone();
  expect(sent).toEqual([]);
  await press("Change: Region");
  await userEvent.selectOptions(card().getByRole("combobox"), "eu-west-1");
  await press("Done");
  await gone();
  expect(sent).toEqual([{ each: { s3: { region: "eu-west-1" }, ec2: { region: "eu-west-1" } } }]);
  cleanup();
  server(TWO, "Made up: no.");
  openAt("/first-run");
  await press("Change: Region");
  await press("Done");
  expect(await card().findByText("Made up: no.")).toBeVisible();
  cleanup();
  server({ ...TWO, tools: ["ec2"], each: { ec2: one("basic", { account: "444455556666" }) } });
  openAt("/first-run");
  await title("Check your choices");
  expect(screen.queryByRole("button", { name: "Change: Region" })).toBeNull();
});
