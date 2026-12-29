import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { leave } from "@/lib/aws-window";
import { open as goOn, questions } from "@/lib/one-window";
import { follow, save } from "@/pages/first-run/ConnectAws";
import { Y } from "@/pages/setup/choices";
import { T as S3 } from "@/pages/setup/tools/words";
import { costsAnswer, COSTS_TOOL } from "@/test/costs-answer";
import { said } from "@/test/account";

// A tool's own page and its setup, on the first setup's own pages (docs/console-plugins.md section 5): made-up answers, nothing on AWS.
const LEVELS = [
  { value: "look", title: "View", text: "It can change nothing.", allows: "The role can only look.", suggested: false },
  { value: "basic", title: "Operate", text: "Everything above, plus start and stop.", allows: "The role can start and stop.", suggested: true }];
const PAGE = { on: false, name: "Amazon EC2", things: "servers", shows: "Your servers and what they cost.", levels: LEVELS, stack: "tidewater-ec2", file: "tidewater-ec2-setup.json",
  does: { can: [{ title: "See your servers", text: "In every region." }], cannot: [{ title: "See your AWS password", text: "You type it on AWS." }],
    made: [{ what: "A role that only Tidewater uses", cost: "Free", name: "tidewater-ec2" }], monthly: "Nothing", undo: "To undo it, delete the stack.", rules: "ec2:Describe*" },
  region: { question: "Where are most of your servers?", lead: "It shows every region." } };
const START = { begun: false, change: false, step: 1, level: "", path: "", region: "", got: false, tries: [], done: false, checks: null, back: false };
const EC2 = { id: "ec2", name: "EC2", version: "1.0.0", answering: true, section: { label: "EC2", group: "AWS" }, request_types: [], setup_page: true,
  tabs: [{ key: "home", label: "Overview", kind: "summary", source: "/v1/pages/home" }, { key: "servers", label: "Servers", kind: "list", source: "/v1/pages/servers" }] };
const listed = (id: string, name: string, state = "available") => ({ id, ids: [id], name: "Tidewater for " + name, what: "", state, steps: [], apt: "tidewater-" + id,
  page: { name, line: "What " + name + " costs", does: [{ title: "See all of " + name, text: "In one list." }] } });
const CATALOG = { source: "off", // As the server sends them once EC2 is installed: that one first, each with its own place.
  tools: [{ ...listed("ec2", "Amazon EC2"), place: 1 }, { ...listed("s3", "Amazon S3"), place: 0 }, { ...listed("redshift", "Amazon Redshift"), place: 2 }] };
const view = (state: object | null, page: object = {}, more: object = {}) => ({ tool: "ec2", page: { ...PAGE, ...page }, runs: state !== null, state: state && { ...START, ...state }, ...more });
const POST = "POST /api/v1/setup/tools/ec2";

function api(answers: Record<string, Answer>, plugins: object[] = [EC2], on: boolean | null = false) {
  return mockApi({ "/api/v1/plugins": { plugins, registered: [], folder: "/plugins.d" }, "/api/v1/catalog": CATALOG,
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] },
    "/api/v1/plugins/ec2/pages/home": { contract: "v1", kind: "summary", title: "Amazon EC2", cards: [{ label: "Running", value: 4 }] },
    "/api/v1/setup/tools": { runs: true, tools: plugins.length ? { ec2: { on, name: "Amazon EC2" } } : {} }, ...answers });
}
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const menu = () => within(screen.getByRole("navigation", { name: "Main" }));
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Back", () => {
  it("only goes back: it never starts the test of the connection, nor sends what was pasted", async () => {
    for (const [state, action] of [[{ begun: true, step: 6, level: "look", region: "eu-west-1", back: true }, "connect"], [{ begun: true, step: 5, level: "look", region: "eu-west-1", got: true }, "returned"]] as const) {
      const calls = api({ "/api/v1/setup/tools/ec2": view(state), [POST]: () => ({ body: view(state) }) });
      const page = openAt("/tools/ec2/setup" + (action === "returned" ? "#paste" : ""));
      const back = await screen.findByRole("button", { name: "Back" });
      if (action === "returned") await userEvent.type(screen.getByRole("textbox", { name: /AWS|value/i }), "tidewater-connect:made-up");
      await userEvent.click(back);
      await new Promise((r) => setTimeout(r, 50));
      expect(calls.filter((c) => c.method === "POST").map((c) => (c.body as { action: string }).action)).not.toContain(action);
      page.unmount();
    }
  });
});

describe("before it is on", () => {
  it("Home, the first time: the admin account is nobody's name, so it is only welcomed", async () => {
    api({ "/api/v1/me": { ...ADMIN_ME, person: { id: "owner", name: "admin" }, identity: "owner" } }, []);
    openAt("/");
    await screen.findByTestId("first-tools");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^Welcome$/);
  });

  it("Home, the first time: every tool with the way to its page, and the menu shows none that is not installed", async () => {
    api({}, []);
    openAt("/");
    expect(await screen.findByRole("heading", { name: "Welcome, Robin" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /^Open its page/ }).map((a) => a.getAttribute("href"))).toEqual(["/app/tools/s3", "/app/tools/ec2", "/app/tools/redshift"]);
    expect(within(screen.getByTestId("first-tools")).getAllByText("Not installed")).toHaveLength(3);
    expect(menu().getAllByRole("link").map((a) => a.textContent)).toEqual(["Home", "Operate", "Settings"]);
  });

  it("the page of a tool that is not installed has its name above it, and is found by searching", async () => {
    api({}, []);
    openAt("/tools/ec2");
    expect(await screen.findByText("sudo apt install tidewater-ec2")).toBeInTheDocument();
    expect(document.title).toMatch(/^Not installed · EC2/);
    expect(menu().queryByRole("link", { name: /EC2/ })).toBeNull();
    await userEvent.keyboard("{Control>}k{/Control}");
    const box = within(await screen.findByRole("dialog"));
    expect(box.queryByText(/EC2/)).toBeNull();
    await userEvent.type(box.getByRole("combobox"), "ec2");
    expect((await box.findAllByText(/EC2/)).length).toBeGreaterThan(0);
  });

  it("Home as it was once a tool is on, and in a sample console", async () => {
    api({}, [EC2], true);
    const one = openAt("/");
    expect(await screen.findByRole("heading", { name: /^Good / })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Open the page of Amazon S3" })).toHaveAttribute("href", "/app/tools/s3");
    one.unmount();
    api({ "/api/v1/me": { ...ADMIN_ME, sample: true } }, []);
    openAt("/");
    expect(await screen.findByRole("heading", { name: /^Good / })).toBeInTheDocument();
    expect(menu().queryByText("Not installed")).toBeNull();
  });

  it("not installed: what it does and the line to copy; the console runs nothing, and the page changes when the tool is there", async () => {
    let here: object[] = [];
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = api({ "/api/v1/plugins": () => ({ body: { plugins: here, registered: [], folder: "/plugins.d" } }), "/api/v1/setup/tools/ec2": view({}) }, []);
    openAt("/tools/ec2");
    expect(await screen.findByText("sudo apt install tidewater-ec2")).toBeInTheDocument();
    expect(screen.getByText("See all of Amazon EC2")).toBeInTheDocument();
    here = [EC2];
    await vi.advanceTimersByTimeAsync(5_100);
    expect(await screen.findByRole("button", { name: "Set up Amazon EC2" })).toBeInTheDocument();
    expect(calls.every((c) => c.method === "GET")).toBe(true);
    vi.useRealTimers();
  });

  it("installed and off: its tabs lead to its page, and Turn on starts with what it may do", async () => {
    let now = view({});
    const calls = api({ "/api/v1/setup/tools/ec2": () => ({ body: now }), [POST]: () => ({ body: (now = view({ begun: true })) }) });
    openAt("/p/ec2/home");
    expect(await screen.findByText("Installed, but not set up yet.")).toBeInTheDocument();
    expect(menu().getByRole("link", { name: /EC2\s*Off/ })).toHaveAttribute("aria-current", "page");
    expect(menu().getAllByRole("link").map((a) => a.getAttribute("href")).slice(1, 3)).toEqual(["/app/tools/ec2", "/app/services"]);   // installed: in the menu; S3 and Redshift are not
    await userEvent.click(await screen.findByRole("button", { name: "Remove it from this computer" }));
    const card = within(await screen.findByTestId("sheet"));
    expect(card.getByText("sudo apt remove tidewater-ec2")).toBeInTheDocument();
    expect(card.getByText("Its settings and your choices.")).toBeInTheDocument();
    expect(card.getByText("Nothing changes.")).toBeInTheDocument();
    await userEvent.click(card.getByRole("button", { name: "Cancel" }));
    await press("Set up Amazon EC2");
    expect(await screen.findByRole("heading", { name: "What may Tidewater do with Amazon EC2?", level: 1 })).toBeInTheDocument();
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({ action: "start", input: {} });
    expect(calls.some((c) => c.url.includes("/plugins/ec2/pages/"))).toBe(false);   // a tool that is off is asked for none of its pages
  });

  it("someone who is not the owner is told who can turn it on", async () => {
    api({ "/api/v1/setup/tools/ec2": view(null) });
    openAt("/tools/ec2");
    expect(await screen.findByText("Sign in with the admin account to turn it on.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Turn on/ })).toBeNull();
  });

  it("left half-way: carry on where it was, or start again", async () => {
    let now = view({ begun: true, step: 5, level: "basic", path: "have", region: "us-east-1" });
    const calls = api({ "/api/v1/setup/tools/ec2": () => ({ body: now }), [POST]: () => ({ body: (now = view({ begun: true })) }) });
    openAt("/tools/ec2");
    expect(await screen.findByText("Not set up yet. You stopped at “Let Tidewater manage Amazon EC2”.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Carry on" })).toHaveAttribute("href", "/app/tools/ec2/setup");
    await press("Start again");
    expect(await screen.findByText("Set up Amazon EC2")).toBeInTheDocument();
    expect(screen.queryByText(/of 7/)).toBeNull();
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({ action: "again", input: {} });
  });
});

describe("the setup's own pages", () => {
  /** A stand-in for the server's place: each press answers with the next state given. */
  function walk(first: object, next: Record<string, (input: Record<string, string>) => { status?: number; body: unknown }>, more: object = {}) {
    let now: unknown = view({ begun: true, ...first }, {}, more);
    return api({ "/api/v1/setup/tools/ec2": () => ({ body: now }), [POST]: (_: string, b: unknown) => {
      const { action, input } = b as { action: string; input: Record<string, string> };
      const r = next[action](input);
      if (!r.status) now = r.body;
      return r;
    } });
  }
  const sent = (calls: { method: string; body: unknown }[]) => calls.filter((c) => c.method === "POST" && !(c as { url?: string }).url?.endsWith("/aws-link")).map((c) => c.body);

  it("Redshift's tick goes with the level, and its last step opens right after it is connected", async () => {
    const makes = { makes: true };
    const at = (state: object, page: object = {}) => ({ body: { ...view({ begun: true, ...state }, { ...makes, ...page }) } });
    let now: unknown = at({ step: 2 }).body;
    const calls = api({ "/api/v1/setup/tools/ec2": () => ({ body: now }), "/api/v1/plugins/ec2/pages/servers/first": { contract: "v1", kind: "detail", title: "Do you want a warehouse now?", facts: [] },
      [POST]: (_: string, b: unknown) => {
        const { action } = b as { action: string };
        const r = action === "level" ? at({ step: 7, level: "look", make: true, done: true, checks: [] }, { on: true, level: "look", make: true, last: "/v1/pages/servers/first" }) : { body: view({ begun: false }, { on: true }) };
        now = r.body;
        return r;
      } }, [EC2], true);
    openAt("/tools/ec2/setup");
    const tick = await screen.findByRole("checkbox", { name: "Also let it make a warehouse" });
    expect(tick).not.toBeChecked();
    await userEvent.click(tick);
    await userEvent.click(screen.getByRole("radio", { name: /View/ }));
    await press(/^Next/);
    expect(await screen.findByRole("heading", { level: 1, name: "Do you want a warehouse now?" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/app/p/ec2/servers/at/servers/first");
    expect(sent(calls)).toEqual([{ action: "level", input: { level: "look", make: true } }, { action: "leave", input: {} }]);
  });

  it("a change of a level that asks for folders starts with the ones it has, and the tool's no stands at the box", async () => {
    const asks = [{ key: "folders", kind: "list", label: "Folders it may read", line: "One on each line.", required: true, max: 3, placeholder: "" }];
    const base = view({ begun: true, change: true, step: 2, answers: { folders: ["s3://made-up/sales/"] } }, { on: true, level: "look" });
    const levels = base.page.levels.map((l: object, n: number) => (n ? l : { ...l, asks }));
    let now: unknown = { ...base, page: { ...base.page, levels } };
    const no = "Write a folder after the bucket.";
    const calls = api({ "/api/v1/setup/tools/ec2": () => ({ body: now }), [POST]: () => { now = { ...base, page: { ...base.page, levels }, state: { ...base.state, level: "look", problems: { folders: no } } }; return { body: now }; } });
    openAt("/tools/ec2/setup");
    const box = await screen.findByLabelText("Folders it may read");
    expect(box).toHaveValue("s3://made-up/sales/");
    await press(/^Next/);
    expect(await screen.findByText(no)).toBeInTheDocument();
    expect(sent(calls)).toEqual([{ action: "level", input: { level: "look", answers: { folders: ["s3://made-up/sales/"] } } }]);
  });

  const S3_IN = { known: { account: "444455556666", region: "eu-west-1", tool: "s3", name: "Files" } };

  it("with Amazon S3 connected: what it may do, the choices, Confirm on AWS; the account and the region are S3's and nobody is asked", async () => {
    const calls = walk({}, {
      read: () => ({ body: view({ begun: true, step: 2 }) }),
      level: (i) => ({ body: view({ begun: true, step: 3, level: i.level }, {}, S3_IN) }),
      account: (i) => ({ body: view({ begun: true, step: 4, level: "look", path: i.path }, {}, S3_IN) }),
      region: (i) => ({ body: view({ begun: true, step: 5, level: "look", path: "have", region: i.region }, {}, S3_IN) }),
    });
    openAt("/tools/ec2/setup");
    await screen.findByRole("heading", { name: "What may Tidewater do with Amazon EC2?", level: 1 });
    await userEvent.click(screen.getByRole("radio", { name: /View/ }));
    await press(Y.next.checkOne);
    expect(await screen.findByRole("heading", { name: Y.titleOne })).toBeInTheDocument();
    expect(document.body).toHaveTextContent(Y.lead);
    expect(document.body).toHaveTextContent("View");
    expect(document.body).toHaveTextContent("eu-west-1");
    expect(screen.queryByRole("textbox")).toBeNull();
    await press(Y.confirm);
    expect(await screen.findByRole("heading", { name: S3.confirm.of("Amazon EC2") })).toBeInTheDocument();
    expect(document.body).toHaveTextContent("4444 5555 6666");
    expect(document.body).toHaveTextContent("The same account as your other tools.");
    expect(sent(calls)).toEqual([{ action: "read", input: {} }, { action: "level", input: { level: "look" } }, { action: "account", input: { path: "have" } }, { action: "region", input: { region: "eu-west-1" } }]);
  });

  it.each([3, 4])("left at the old page %i, with nothing connected: it goes on at Check your choice, and nothing is asked again", async (step) => {
    const calls = walk({ step, level: "look", path: step === 4 ? "have" : "" }, {
      account: () => ({ body: view({ begun: true, step: 4, level: "look", path: "have" }) }),
      region: (i) => ({ body: view({ begun: true, step: 5, level: "look", path: "have", region: i.region }) }) });
    openAt("/tools/ec2/setup");
    await screen.findByRole("heading", { name: Y.titleOne });
    expect(document.body).toHaveTextContent("us-east-1");
    expect(screen.queryByRole("button", { name: /^Change/ })).toBeNull();
    await press(Y.confirm);
    await screen.findByRole("heading", { name: S3.confirm.of("Amazon EC2") });
    expect(sent(calls).at(-1)).toEqual({ action: "region", input: { region: "us-east-1" } });
    expect(sent(calls)).toHaveLength(step === 4 ? 1 : 2);
  });

  it.each<[string | undefined, string]>([["111122223333", "AWS's link"], [undefined, "a pasted value"]])("made in another account than Amazon S3's (%s, by %s): not connected, and the way back to a new setup file", async (connected, _way) => {
    const calls = walk({ step: 5, level: "look", path: "have", region: "eu-west-1" }, { go: () => ({ body: view({ begun: true, step: 5, level: "look", path: "have", region: "eu-west-1" }, {}, S3_IN) }) },
      { ...S3_IN, other_account: { entered: "444455556666", fixed: true, ...(connected ? { connected } : {}) } });
    openAt("/tools/ec2/setup");
    expect(await screen.findByRole("heading", { name: S3.other.title })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Your other tools use4444 5555 6666");
    expect(!!screen.queryByText(S3.other.hidden)).toBe(!connected);
    expect(document.body).toHaveTextContent("Choose the stack tidewater-ec2, then the Delete button, then Delete again");
    expect(screen.queryByRole("button", { name: /instead/ })).toBeNull();
    await press(S3.other.right);
    expect(await screen.findByRole("heading", { name: S3.confirm.of("Amazon EC2") })).toBeInTheDocument();
    expect(sent(calls)).toEqual([{ action: "go", input: { step: 5 } }]);
  });

  it("the first tool, in the wrong account: No says what to do, and a new setup file comes with Confirm on AWS", async () => {
    const calls = walk({ step: 6, back: true, level: "basic", region: "eu-west-1", account: "111122223333" }, {
      other: () => ({ body: view({ begun: true, step: 4, level: "basic", path: "have", region: "eu-west-1" }) }),
      go: () => ({ body: view({ begun: true, step: 5, level: "basic", path: "have", region: "eu-west-1" }) }) });
    openAt("/tools/ec2/setup");
    await userEvent.click(await screen.findByRole("button", { name: "No, it’s the wrong account" }));
    expect(await screen.findByRole("heading", { name: "Start again in another AWS account" })).toBeInTheDocument();
    expect(document.body).toHaveTextContent("Amazon EC2 is not turned on");
    await press(S3.notThis.next);
    expect(await screen.findByRole("heading", { name: S3.confirm.of("Amazon EC2") })).toBeInTheDocument();
    expect(sent(calls)).toEqual([{ action: "other", input: {} }, { action: "go", input: { step: 5 } }]);
  });

  it("5: the button to AWS is there from the start; only its own button downloads the file; it opens only an https address, and a browser that opens no tab is said", async () => {
    const file = vi.spyOn(save, "file").mockResolvedValue(undefined);
    const to = vi.fn(), shut = vi.fn();
    const tab = vi.spyOn(leave, "tab").mockReturnValue({ to, shut });
    let address = "https://us-east-1.console.aws.amazon.com/cloudformation/home";
    walk({ step: 5, level: "basic", path: "have", region: "us-east-1" }, { open: () => ({ body: view({ begun: true, step: 5, got: true, region: "us-east-1" }, {}, { open: address }) }) });
    openAt("/tools/ec2/setup");
    expect(await screen.findByRole("button", { name: "Open CloudFormation in AWS" })).toBeEnabled();
    expect(file).not.toHaveBeenCalled();
    await press("Download the setup file");
    expect(file).toHaveBeenCalledWith("/api/v1/setup/tools/ec2/file", "tidewater-ec2-setup.json");
    expect(await screen.findByRole("button", { name: "Download the setup file again" })).toBeInTheDocument();
    await press("Open CloudFormation in AWS");
    await waitFor(() => expect(to).toHaveBeenCalledWith(address));
    address = "javascript:alert(1)";
    await press("Open CloudFormation in AWS");
    await waitFor(() => expect(shut).toHaveBeenCalled());
    expect(to).toHaveBeenCalledTimes(1);
    tab.mockReturnValue(null);
    address = "https://us-east-1.console.aws.amazon.com/cloudformation/home";
    await press("Open CloudFormation in AWS");
    expect(await screen.findByText(/Your browser didn’t open a new window/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: address })).toHaveAttribute("href", address);   // the way there all the same
  });

  it.each([["ec2", "arrived", { step: 6, back: true, account_checked: true }], ["ec2", "on", { step: 7, done: true }], ["redshift", "arrived", { step: 6, back: true, account_checked: true }], ["redshift", "over", { begun: false }]])(
    "two pages (%s): the one left waiting for AWS notices by itself that the answer %s in the other, says to carry on there, and tests nothing", async (id, how, then) => {
    const was = follow.every;
    follow.every = 20;
    try {
      const at = { begun: true, step: 5, got: true, level: "basic", path: "have", region: "us-east-1" }, url = "/api/v1/setup/tools/" + id;
      let now: object = { ...view(at), tool: id }, reads = 0;
      const calls = api({ [url]: () => { reads++; return { body: now }; }, ["POST " + url]: () => ({ status: 409, body: { error: "It is on already." } }) }, [{ ...EC2, id }]);
      openAt("/tools/" + id + "/setup");
      expect(await screen.findByRole("button", { name: "Open CloudFormation in AWS" })).toBeEnabled();
      await waitFor(() => expect(reads).toBeGreaterThan(2));
      now = { ...view({ ...at, ...then }, { on: how !== "arrived" }), tool: id };
      expect(await screen.findByRole("heading", { level: 1, name: "You’re back from AWS" })).toHaveFocus();
      now = { ...view({ begun: false }, { on: true }), tool: id };   // and wherever the other one gets to
      const before = reads;
      await waitFor(() => expect(reads).toBeGreaterThan(before + 2));
      expect(screen.getByText("Carry on in the window AWS opened. You can close this one.")).toBeVisible();
      expect(calls.filter((c) => c.method === "POST" && c.url !== "/api/v1/setup/aws-link")).toEqual([]);   // the link only asks for an address
    } finally { follow.every = was; }
  });

  it("the value pasted by hand: a refusal is said at the box, and an access key does not stay in it", async () => {
    walk({ step: 5, got: true, level: "basic", path: "have", region: "us-east-1" }, {
      returned: () => ({ status: 422, body: { error: "That looks like an access key.", fields: { value: "That looks like an access key." } } }) });
    openAt("/tools/ec2/setup#paste");
    await userEvent.type(await screen.findByLabelText("ConnectionValue"), "AKIA" + "MADEUP");
    await press("Test the connection");
    expect(await screen.findByRole("alert")).toHaveTextContent("That looks like an access key.");
    expect(screen.getByLabelText("ConnectionValue")).toHaveValue("");
  });

  it("a link from AWS that brought nothing leaves what is typed in the box", async () => {
    const to = vi.spyOn(goOn, "to").mockImplementation(() => {});
    let says: object = {};
    walk({ step: 5, got: true, level: "basic", path: "have", region: "us-east-1" }, {}, {});
    const plain = globalThis.fetch, once = () => { const now = JSON.stringify(says); says = {}; return now; };
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => (String(url).endsWith("/setup/windows") ? Promise.resolve(new Response(once(), { status: 200 })) : plain(url, init))));
    questions.on = true;
    try {
      openAt("/tools/ec2/setup#paste");
      await userEvent.type(await screen.findByLabelText("ConnectionValue"), "half");
      says = { goes_on: "x", to: "/app/tools/ec2/setup#paste" };
      window.dispatchEvent(new Event("focus"));
      await waitFor(() => expect(sessionStorage.getItem("tw_window_took")).toBeNull());
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.getByLabelText("ConnectionValue")).toHaveValue("half");
      expect(to).not.toHaveBeenCalled();
      says = { goes_on: "y", to: "/app/tools/ec2/setup" };
      window.dispatchEvent(new Event("focus"));
      await waitFor(() => expect(to).toHaveBeenCalledWith("/app/tools/ec2/setup"));
    } finally { questions.on = false; }
  });

  it("6 and 7: the account of the link is shown and only the yes tests it, a refusal by AWS can be tried again, then it is on and its tabs open", async () => {
    const at7 = { begun: true, step: 7, level: "basic", account: "444455556666" };
    let tests = 0;
    const calls = walk({ step: 6, back: true, level: "basic", account: "444455556666" }, {
      connect: () => {
        return ++tests === 1 ? { body: view({ ...at7, checks: [{ ok: false, title: "AWS refused the sign-in.", text: "Nothing is lost.", exact: "AccessDenied (example)" }] }) }
          : { body: view({ ...at7, done: true, checks: [{ ok: true, title: "Sees your servers", text: "6 servers.", exact: "" }] }, { on: true, level: "basic" }) };
      },
      leave: () => ({ body: view({}, { on: true, level: "basic" }) }),
    });
    openAt("/tools/ec2/setup");
    expect(await screen.findByRole("heading", { name: "Is this the AWS account you want to use?" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: said("4444 5555 6666") })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(sent(calls)).toEqual([]);
    await press("Yes, test the connection");
    expect(sent(calls)).toEqual([{ action: "connect", input: { account: "444455556666" } }]);
    expect(await screen.findByRole("alert")).toHaveTextContent("AWS refused the sign-in.Nothing is lost.");
    expect(screen.getByText("AccessDenied (example)")).toBeInTheDocument();
    await press("Test again");
    expect(await screen.findByRole("heading", { name: S3.on.title("Amazon EC2") })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: said("4444 5555 6666") })).toBeInTheDocument();
    await press("Open Amazon EC2");
    expect(await screen.findByText("Running")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/app/p/ec2/home");
  });

  it("Finish later keeps the place and sends nothing", async () => {
    const calls = walk({ step: 4, level: "basic", path: "have" }, {});
    openAt("/tools/ec2/setup");
    await screen.findByRole("heading", { name: Y.titleOne });
    await press("Finish later");
    expect(await screen.findByText("Your place is kept.")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Carry on" })).toBeInTheDocument();
    expect(sent(calls)).toEqual([]);
  });
});

describe("once it is on", () => {
  const ON = { on: true, level: "look", account: "444455556666", region_now: "us-east-1" };
  it("its settings say what it may do, its own page does not; a change is the setup's page, and Leave it as it is leads back to the settings", async () => {
    let now = view({}, ON);
    const calls = api({ "/api/v1/setup/tools/ec2": () => ({ body: now }), "/api/v1/plugins/ec2/settings": () => ({ status: 404, body: { error: "EC2 has no settings." } }), "/api/v1/plugins/ec2/settings/page": { state: "on", settings: [], groups: null }, [POST]: (_: string, b: unknown) => ({ body: (now = (b as { action: string }).action === "change"
      ? view({ begun: true, change: true, step: 2, region: "us-east-1" }, ON) : view({}, ON)) }) }, [EC2], true);
    const own = openAt("/p/ec2/home");
    expect(await screen.findByText("Running")).toBeInTheDocument();
    expect(screen.queryByText("What Tidewater may do here")).toBeNull();
    own.unmount();
    openAt("/settings/tools/ec2");
    await userEvent.click(await screen.findByRole("button", { name: "Change what it may do" }));
    expect(await screen.findByText("Change what Tidewater may do")).toBeInTheDocument();
    expect(screen.queryByText(/of 7/)).toBeNull();
    expect(screen.getByRole("radio", { name: /View/ })).toBeChecked();
    await press("Leave it as it is");
    await waitFor(() => expect(window.location.pathname).toBe("/app/settings/tools/ec2"));
    expect(calls.filter((c) => c.method === "POST").map((c) => (c.body as { action: string }).action)).toEqual(["change", "leave"]);
  });

  it("its own page and an old setup link lead to it, and an unknown state is never said to be off", async () => {
    api({ "/api/v1/setup/tools/ec2": view({}, ON) }, [EC2], true);
    const one = openAt("/tools/ec2");
    await waitFor(() => expect(window.location.pathname).toBe("/app/p/ec2/home"));
    one.unmount();
    const two = openAt("/first-run?step=ec2/turn-on");
    await waitFor(() => expect(window.location.pathname).toBe("/app/p/ec2/home"));
    two.unmount();
    api({ "/api/v1/setup/tools/ec2": () => ({ status: 502, body: { error: "EC2 did not answer." } }) }, [EC2], null);
    openAt("/p/ec2/home");
    expect(await screen.findByText("Running")).toBeInTheDocument();
    expect(menu().queryByText("Off")).toBeNull();
  });
});

describe("a tool with one level: Costs", () => {
  const COSTS = { ...COSTS_TOOL, setup_page: true };
  const ONE = { name: "Ledger", things: "costs", stack: "tidewater-ledger", file: "tidewater-ledger-setup.json", levels: [{ value: "read", title: "Read only", text: "It can change nothing.", allows: "The role can only read.", suggested: false }] };
  const costs = (state: object | null, page: object = {}) => ({ ...view(state, { ...ONE, ...page }), tool: "ledger" });
  const at = (doc: object, on: boolean, more: Record<string, Answer> = {}) => api({ "/api/v1/setup/tools": { runs: true, tools: { ledger: { on, name: "Ledger" } } },
    "/api/v1/setup/tools/ledger": doc, "/api/v1/plugins/ledger/pages/overview": costsAnswer("overview"), ...more }, [COSTS]);

  it("off: its page says it has no access to your costs, and nothing about picking", async () => {
    at(costs({}), false);
    openAt("/p/ledger/costs-overview");
    expect(await screen.findByText("Installed, but not set up yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set up Ledger" })).toBeInTheDocument();
    expect(screen.getByText(/^Ledger is installed. Next, read what it may do and confirm it on AWS\. Nothing changes/)).toBeInTheDocument();
  });

  it("step 2 shows the one level with nothing to pick, and Next sends it", async () => {
    let now = costs({ begun: true, step: 2 });
    const calls = at({}, false, { "/api/v1/setup/tools/ledger": () => ({ body: now }), "POST /api/v1/setup/tools/ledger": () => ({ body: (now = costs({ begun: true, step: 3, level: "read" })) }) });
    openAt("/tools/ledger/setup");
    expect(await screen.findByRole("heading", { name: "What may Tidewater do with Ledger?", level: 1 })).toBeInTheDocument();
    await press(Y.next.checkOne);
    expect(await screen.findByRole("heading", { name: Y.titleOne })).toBeInTheDocument();
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({ action: "level", input: { level: "read" } });
  });

  it("connected: says once to delete the stack of the early try, only where there was one", async () => {
    const done = costs({ begun: true, step: 7, done: true, checks: [], level: "read" }, { on: true, level: "read" });
    at(done, true);
    const one = openAt("/tools/ledger/setup");
    expect(await screen.findByRole("button", { name: "Open Ledger" })).toBeInTheDocument();
    expect(screen.queryByText("Delete the old stack in AWS")).toBeNull();
    one.unmount();
    at({ ...done, old_stack: "tidewater-costs" }, true);
    openAt("/tools/ledger/setup");
    expect(await screen.findByText("Delete the old stack in AWS")).toBeInTheDocument();
    expect(screen.getByText("tidewater-costs")).toBeInTheDocument();
  });

  it("on: its settings say what it may do, with no button to change it, and its tabs do not", async () => {
    at(costs({}, { on: true, level: "read" }), true, { "/api/v1/plugins/ledger/settings": () => ({ status: 404, body: { error: "Ledger has no settings." } }), "/api/v1/plugins/ledger/settings/page": { state: "on", settings: [], groups: null } });
    const one = openAt("/settings/tools/ledger");
    expect(await screen.findByText("What Tidewater may do here")).toBeInTheDocument();
    expect(screen.getByText("Read only")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change what it may do" })).toBeNull();
    one.unmount();
    at(costs({}, { on: true, level: "read" }), true, { "/api/v1/plugins/ledger/pages/idle": costsAnswer("idle") });
    openAt("/p/ledger/costs-idle");
    await waitFor(() => expect(screen.getByRole("heading", { name: "Not in use", level: 1 })).toBeInTheDocument());
    expect(screen.queryByText("What Tidewater may do here")).toBeNull();
  });
});
