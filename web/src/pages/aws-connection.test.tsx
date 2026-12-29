import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { awsPage, cleanTool, OFF_FOR_NOW, W, wordsOf } from "@/pages/aws-connection";
import { L } from "@/pages/AwsConnection";
import { uploadPage } from "@/pages/first-run/connect-api";

afterEach(() => vi.unstubAllGlobals());

const link = (stack: string) => `https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks?filteringText=${stack}`;
const at = (stack: string, region = "us-east-1") => ({ account: "444455556666", region, stack, link: link(stack) });
const S3 = { tool: "buckets", name: "S3 buckets", step: "aws-connect", state: "connected", ...at("tidewater") };
const EC2 = { tool: "ec2", name: "EC2 servers", step: "turn-on", state: "connected", ...at("tidewater-ec2") };
const HOUSE = { tool: "redshift", name: "Redshift warehouse", step: "turn-on", state: "connected", ...at("tidewater-redshift", "us-west-2") };
type Row = { tool: string; name: string; step: string; [k: string]: unknown };
const off = ({ tool, name, step }: Row, more = {}) => ({ tool, name, step, state: "not-connected", ...more });
const PATH = "/api/v1/settings/aws/tools";
const plugin = (id: string, step: string) => ({ id, name: id, version: "1.0.0", answering: true, section: { label: id }, settings: true, tabs: [], request_types: [], agents: [], now_checks: [],
  setup_steps: [{ id: step, title: "Connect" }] });
const settings = (id: string) => ({ plugin: { id, name: id, label: id }, line: "", base: "b", waiting: {}, status: [], problem: null, answering: true, sections: [], values: {} });
const SHOWN = { ...ADMIN_ME, aws_disconnect_page: true };
/** A console with those tools; a change's answer is what the list says from then on, as on the server. */
function world(tools: unknown[], extra: Record<string, Answer> = {}) {
  return mockApi({ "/api/v1/me": SHOWN, "/api/v1/plugins": { plugins: [plugin("buckets", "aws-connect"), plugin("ec2", "turn-on"), plugin("lamps", "first-lamp")] },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] },
    "/api/v1/plugins/buckets/settings": settings("buckets"), "/api/v1/plugins/ec2/settings": settings("ec2"), "/api/v1/plugins/lamps/settings": settings("lamps"),
    [PATH]: { tools }, ...extra });
}
const posts = <C extends { method: string; url: string }>(calls: C[]) => calls.filter((c) => c.method === "POST" && !c.url.endsWith("/aws-link"));
const button = (name: string) => screen.findByRole("button", { name });
const yes = async (name: string) => userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: W.go(name) }));

describe("Settings > AWS connection", () => {
  it("has a row for each tool, with its stack, its state and the way to its settings, or Connect; the account and region stand once", async () => {
    const calls = world([S3, EC2, off(HOUSE)]);
    openAt("/settings/aws");
    expect(await screen.findByRole("heading", { name: "AWS connection", level: 1 })).toBeInTheDocument();
    const rows = (await screen.findAllByRole("row")).slice(1);
    expect(rows.map((r) => r.textContent)).toEqual(["Amazon S3–tidewaterConnected", "Amazon EC2–tidewater-ec2Connected", `Amazon Redshift${L.off}––Not connectedConnect`]);
    expect(screen.getByText("2 tools connected")).toBeInTheDocument();
    expect(screen.getByText(L.account[0]).parentElement).toHaveTextContent("4444 5555 6666");
    expect(screen.getByText(L.region[0]).parentElement).toHaveTextContent("US East (N. Virginia), us-east-1");
    expect(within(rows[0]).getByRole("link", { name: "Amazon S3" })).toHaveAttribute("href", "/app/settings/tools/buckets#aws-connection");
    expect(within(rows[2]).getByRole("link", { name: "Connect Redshift" })).toHaveAttribute("href", "/app/first-run?step=redshift/turn-on");
    expect(posts(calls)).toEqual([]);
  });

  it("says what each tool may do, and in each row where it is when the tools are not all in one place", async () => {
    world([S3, HOUSE], { "/api/v1/plugins": { plugins: [{ ...plugin("buckets", "aws-connect"), setup_page: true }] },
      "/api/v1/setup/tools/buckets": { tool: "buckets", runs: true, state: null, page: { name: "Amazon S3", on: true, level: "manage", levels: [{ value: "view", title: "View" }, { value: "manage", title: "Manage" }] } } });
    openAt("/settings/aws");
    expect(await screen.findByRole("cell", { name: "Manage" })).toBeInTheDocument();
    expect(screen.queryByText(L.region[0])).toBeNull();
    expect(screen.getByRole("row", { name: /Amazon Redshift/ })).toHaveTextContent("4444 5555 6666, us-west-2");
  });

  it("names the main account and the sign-in, once AWS sign-in is on", async () => {
    world([S3], { "/api/v1/signin-choice": { choice: "aws", aws_ready: true, on: true, from_settings: false, problem: "", next: "/app/" }, "/api/v1/setup/place": { v: 1, kept: { main: "111122223333" } },
      "/api/v1/setup/aws-account": { number: "444455556666" } });
    openAt("/settings/aws");
    expect((await screen.findByText(L.main[0])).parentElement).toHaveTextContent("1111 2222 3333");
    expect(screen.getByText(L.signIn[0]).parentElement).toHaveTextContent(L.signIn[1]);
  });

  it("the menu has the entry by its new name, at the old address; switched off, neither is there", async () => {
    world([S3]);
    const page = openAt("/settings/appearance");
    const entry = await within(await screen.findByRole("navigation", { name: "Settings" })).findByRole("link", { name: "AWS connection" });
    expect(entry).toHaveAttribute("href", "/app/settings/aws");
    page.unmount();
    const calls = world([S3], { "/api/v1/me": ADMIN_ME });
    openAt("/settings/aws");
    expect(await screen.findByRole("heading", { name: "Not here", level: 1 })).toBeInTheDocument();
    expect(calls.some((c) => c.url.startsWith("/api/v1/settings/aws"))).toBe(false);
  });

  it("asks first; Cancel sends nothing, and yes disconnects that tool alone", async () => {
    const calls = world([S3, EC2, HOUSE], { [`POST ${PATH}/ec2/disconnect`]: () => ({ body: off(EC2, { result: "disconnected", left: at("tidewater-ec2") }) }) });
    openAt("/settings/tools/ec2");
    await userEvent.click(await button(W.go("EC2")));
    const card = await screen.findByTestId("sheet");
    expect(card).toHaveTextContent(`Disconnect EC2 from AWS?`);
    for (const words of [wordsOf(EC2).stops, wordsOf(EC2).stays, "S3 and Redshift stay connected. Nothing changes there."]) expect(within(card).getByText(words)).toBeInTheDocument();
    await userEvent.click(within(card).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    expect(posts(calls)).toEqual([]);
    await userEvent.click(await button(W.go("EC2")));
    await yes("EC2");
    expect(await screen.findByText(W.gone("EC2"))).toBeInTheDocument();
    expect(posts(calls).map((c) => c.url)).toEqual([`${PATH}/ec2/disconnect`]);
  });

  it("a tool that does not answer says why, and is offered neither", async () => {
    world([{ tool: "ec2", name: "EC2 servers", step: "turn-on", state: "no-answer", error: "EC2 servers: it has not answered yet" }]);
    openAt("/settings/aws");
    expect(await screen.findByText("No answer")).toBeInTheDocument();
    expect(screen.getByText("EC2 servers: it has not answered yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: W.go("EC2") })).toBeNull();
    expect(screen.queryByRole("link", { name: W.connect("EC2") })).toBeNull();
  });

  it("no answer from the console: it says that it is not known, and reads where things stand", async () => {
    const calls = world([S3], { [`POST ${PATH}/buckets/disconnect`]: () => ({ status: 502, body: { error: "no" } }) });
    openAt("/settings/tools/buckets");
    await userEvent.click(await button(W.go("S3")));
    await yes("S3");
    expect(await screen.findByRole("alert")).toHaveTextContent(W.unsure("S3"));
    await waitFor(() => expect(calls.filter((c) => c.method === "GET" && c.url === PATH).length).toBe(2));
  });
});

describe("a tool whose Disconnect also deletes what it read", () => {
  const READS = { ...S3, deletes_read: true }, gone = off(S3, { left: at("tidewater") });
  const drawn = async (first: Row, answers: Row[]) => {
    let now = first;
    const calls = world([], { [PATH]: () => ({ body: { tools: [now, EC2] } }), [`POST ${PATH}/buckets/disconnect`]: () => { const a = answers.shift()!; now = off(S3, { left: a.left, ...(a.read_deleted === false ? { read_deleted: false } : {}) }); return { body: a }; } });
    openAt("/settings/tools/buckets");
    await userEvent.click(await button(W.go("S3")));
    return calls;
  };

  it("says so on the card and in the question, and after it", async () => {
    await drawn(READS, [{ ...gone, result: "disconnected", read_deleted: true }]);
    expect(screen.getByText(/This deletes this computer’s key for S3, and what Tidewater read from AWS with it\. To connect again later/)).toBeInTheDocument();
    const card = await screen.findByTestId("sheet");
    expect(card).toHaveTextContent("Deleted from this computerThis computer’s key for S3. What Tidewater read from AWS for S3: the names, sizes, costs and settings of your buckets, and the names of people and groups. Also the numbers behind the charts, so the charts start again when you connect again.");
    expect(card).toHaveTextContent("Stays on this computerYour settings for S3, and the history of changes made with Tidewater. They can still name some of your buckets and files.");
    await yes("S3");
    expect(await screen.findByText(/ for S3 are deleted\. Your settings for S3 and the history of changes are still here\.$/)).toBeInTheDocument();
    expect(screen.queryByText(W.rest)).toBeNull();
  });

  it("not everything was deleted: said, and Try again sends the same call once more", async () => {
    const calls = await drawn(READS, [{ ...gone, result: "disconnected", read_deleted: false }, { ...gone, result: "disconnected", read_deleted: true }]);
    await yes("S3");
    expect(await screen.findByRole("alert")).toHaveTextContent("S3 is disconnected, but not everything was deleted.");
    await userEvent.click(await button("Try again"));
    expect(await screen.findByText(/ for S3 are deleted\. Your settings for S3 and the history of changes are still here\.$/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(posts(calls).map((c) => c.url)).toEqual([`${PATH}/buckets/disconnect`, `${PATH}/buckets/disconnect`]);
  });

  it("a tool that does not say it: the words from before, and nothing about deleting", async () => {
    await drawn(S3, [{ ...gone, result: "disconnected" }]);
    expect(screen.getByText(/This deletes this computer’s key for S3\. To connect again later/)).toBeInTheDocument();
    expect(await screen.findByTestId("sheet")).not.toHaveTextContent(W.deletedHere);
    await yes("S3");
    expect(await screen.findByText(W.gone("S3"))).toBeInTheDocument();
    expect(screen.queryByText(/are deleted\./)).toBeNull();
  });
});

describe("a tool's own settings page", () => {
  it("shows its connection, and disconnected: the stack first, then what stays, then connect again", async () => {
    const gone = off(S3, { left: at("tidewater") });
    let now: unknown = S3;
    const calls = world([], { [PATH]: () => ({ body: { tools: [now, EC2] } }),
      [`POST ${PATH}/buckets/disconnect`]: () => { now = gone; return { body: { ...gone, result: "disconnected" } }; },
      [`POST ${PATH}/buckets/stack-deleted`]: () => { now = off(S3); return { body: now }; } });
    openAt("/settings/tools/buckets");
    expect(await screen.findByText("tidewater")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: W.connectAgain })).toHaveAttribute("href", "/app/first-run?step=buckets/aws-connect");
    expect(screen.getByText(`${W.what1("S3")} EC2 stays connected. Nothing changes there.`)).toBeInTheDocument();
    await userEvent.click(await button(W.go("S3")));
    await yes("S3");
    expect(await screen.findByText(W.gone("S3"))).toBeInTheDocument();
    const heads = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(heads.filter((h) => [W.next("S3"), W.still, W.reconnect("S3")].includes(h!))).toEqual([W.next("S3"), W.still, W.reconnect("S3")]);
    expect(screen.getByRole("link", { name: W.open })).toHaveAttribute("href", link("tidewater"));
    expect(screen.getByRole("link", { name: W.open })).toHaveAttribute("target", "_blank");
    await userEvent.click(await button(W.deleted));
    expect(await screen.findByText(W.not("S3"))).toBeInTheDocument();
    expect(document.body).toHaveTextContent("A stack named tidewater-s3 or tidewater may still be in AWS.");
    expect(screen.queryByRole("link", { name: W.open })).toBeNull();
    expect(posts(calls).map((c) => [c.url, c.body])).toEqual([[`${PATH}/buckets/disconnect`, {}],
      [`${PATH}/buckets/stack-deleted`, { account: "444455556666", region: "us-east-1", stack: "tidewater" }]]);
  });

  it.each([["its own reason", { error: "Setup is making changes. Wait until it is done." }, "Setup is making changes. Wait until it is done."],
    ["none", {}, W.why("EC2")]])("a disconnect that failed says it is still connected, with %s, and Try again sends it again", async (_n, more, words) => {
    const calls = world([S3, EC2], { [`POST ${PATH}/ec2/disconnect`]: () => ({ body: { ...EC2, result: "failed", ...more } }) });
    openAt("/settings/tools/ec2");
    await userEvent.click(await button(W.go("EC2")));
    await yes("EC2");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(W.stillOn("EC2"));
    expect(alert).toHaveTextContent(words);
    expect(screen.queryByText(W.gone("EC2"))).toBeNull();
    await userEvent.click(await button(W.again));
    await waitFor(() => expect(posts(calls).length).toBe(2));
  });

  it("a tool with nothing else to set still has its connection; one that does not connect to AWS has none and is not asked about", async () => {
    world([S3], { "/api/v1/plugins/buckets/settings": () => ({ status: 404, body: { error: "no" } }) });
    const page = openAt("/settings/tools/buckets");
    expect(await button(W.go("S3"))).toBeInTheDocument();
    page.unmount();
    const calls = world([S3], { "/api/v1/plugins": { plugins: [plugin("lamps", "first-lamp")] } });   // with another tool here the menu asks
    openAt("/settings/tools/lamps");
    expect(await screen.findByRole("heading", { name: "lamps settings" })).toBeInTheDocument();
    expect(screen.queryByText(W.head("lamps"))).toBeNull();
    expect(calls.some((c) => c.url === PATH)).toBe(false);
  });

  it("setup, which waits again after a disconnect, does not take the person away from the link", async () => {
    sessionStorage.clear();
    const calls = world([off(S3, { left: at("tidewater") })], { "/api/v1/setup/steps": { phase: "steps", pending: 1, steps: [], current: null } });
    openAt("/settings/tools/buckets");
    expect(await screen.findByRole("link", { name: W.open })).toBeInTheDocument();
    await waitFor(() => expect(calls.some((c) => c.url === "/api/v1/setup/steps")).toBe(true));
    await waitFor(() => expect(sessionStorage.getItem("tw_first_run_shown")).toBe("1"));
    expect(window.location.pathname).toBe("/app/settings/tools/buckets");
  });

  it("without a link it says how to find the stack", async () => {
    world([off(S3, { left: { ...at("tidewater"), link: "https://example.com/" } })]);
    openAt("/settings/tools/buckets");
    expect(await screen.findByText(W.noLink)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: W.open })).toBeNull();
  });
});

describe("Turn off for now, and Connect again", () => {
  const ON = { ...S3, can_pause: true }, OFF = { ...S3, state: "paused" };

  it("is offered only by a tool that says it can, in its settings and in the question before Disconnect", async () => {
    world([S3, { ...EC2, can_pause: true }]);
    const page = openAt("/settings/tools/buckets");
    await userEvent.click(await button(W.go("S3")));
    expect(within(await screen.findByTestId("sheet")).queryByRole("button", { name: W.instead })).toBeNull();
    expect(screen.queryByText(W.pauseHead("S3"))).toBeNull();
    page.unmount();
    openAt("/settings/tools/ec2");
    expect(await screen.findByText(`${W.pauseText("EC2")} S3 stays connected. Nothing changes there.`)).toBeInTheDocument();
  });

  it("asks first, turns that tool off, and one button connects it again", async () => {
    let now: unknown = ON;
    const calls = world([], { [PATH]: () => ({ body: { tools: [now, EC2] } }),
      [`POST ${PATH}/buckets/pause`]: () => { now = OFF; return { body: { ...OFF, result: "paused" } }; },
      [`POST ${PATH}/buckets/resume`]: () => { now = ON; return { body: { ...ON, result: "connected" } }; } });
    openAt("/settings/tools/buckets");
    await userEvent.click(await button(W.pause));
    const card = await screen.findByTestId("sheet");
    expect(card).toHaveTextContent("Turn off S3 for now?");
    for (const words of ["Tidewater can’t show or change your buckets.", W.keyStaysText, "EC2 stays connected. Nothing changes there."]) expect(within(card).getByText(words)).toBeInTheDocument();
    expect(posts(calls)).toEqual([]);
    await userEvent.click(within(card).getByRole("button", { name: W.pause }));
    expect(await screen.findByText(W.isPaused("S3"))).toBeInTheDocument();
    expect(screen.getByText(W.hasKey)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: W.go("S3") })).toBeInTheDocument();      // Disconnect works from here too
    await userEvent.click(await button(W.resume));
    expect(await screen.findByText(W.resumed("S3"))).toBeInTheDocument();
    expect(await screen.findByText(W.pauseHead("S3"))).toBeInTheDocument();
    expect(posts(calls).map((c) => c.url)).toEqual([`${PATH}/buckets/pause`, `${PATH}/buckets/resume`]);
  });

  it("from the question before Disconnect; the list then has Connect again", async () => {
    world([ON, EC2], { [`POST ${PATH}/buckets/pause`]: () => ({ body: { ...OFF, result: "paused" } }) });
    const page = openAt("/settings/tools/buckets");
    await userEvent.click(await button(W.go("S3")));
    await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: W.instead }));
    await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: W.pause }));
    expect(await screen.findByText(W.isPaused("S3"))).toBeInTheDocument();
    page.unmount();
    world([OFF, EC2]);
    openAt("/settings/aws");
    expect(await screen.findByText(L.paused)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: L.again("S3") })).toHaveTextContent(W.resume);
    expect(screen.getByText("1 tool connected")).toBeInTheDocument();
  });

  it("the stack is gone: from the list it opens the tool's settings, with three ways on, and reading again keeps it", async () => {
    const calls = world([OFF, EC2], { [`POST ${PATH}/buckets/resume`]: () => ({ body: { ...OFF, result: "gone" } }) });
    openAt("/settings/aws");
    await userEvent.click(await button(L.again("S3")));
    expect(await screen.findByRole("alert")).toHaveTextContent(`${W.notAgain("S3")}${W.notAgainText("tidewater")}`);
    expect(window.location.pathname).toBe("/app/settings/tools/buckets");
    expect(screen.getByRole("link", { name: W.open })).toHaveAttribute("href", link("tidewater"));
    expect(screen.getByRole("link", { name: W.setUp })).toHaveAttribute("href", "/app/first-run?step=buckets/aws-connect");
    await userEvent.click(await button(W.again));
    await waitFor(() => expect(posts(calls).length).toBe(2));
    expect(screen.getByRole("alert")).toHaveTextContent(W.notAgain("S3"));
  });

  it("what failed is forgotten once the tool is set up again with another stack", async () => {
    let now: unknown = ON;
    world([], { [PATH]: () => ({ body: { tools: [now, EC2] } }), [`POST ${PATH}/buckets/pause`]: () => ({ body: { ...ON, result: "failed" } }) });
    const page = openAt("/settings/tools/buckets");
    await userEvent.click(await button(W.pause));
    await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: W.pause }));
    expect(await screen.findByRole("alert")).toHaveTextContent(W.notPaused("S3"));
    now = { ...ON, ...at("tidewater-two", "us-west-2") };
    window.dispatchEvent(new Event("visibilitychange"));
    expect(await screen.findByText("tidewater-two")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    page.unmount();
  });

  it.each([["pause", ON, W.pause, W.notPaused("S3"), W.notPausedText("S3")], ["resume", OFF, W.resume, W.stillPaused("S3"), W.notResumedText("S3")]] as const)(
    "%s that failed says how it stands, with the tool's sentence or the console's own", async (what, row, name, head, own) => {
      let error: string | undefined = "This computer has no network just now.";
      world([row], { [`POST ${PATH}/buckets/${what}`]: () => ({ body: { ...row, result: "failed", ...(error ? { error } : {}) } }) });
      openAt("/settings/tools/buckets");
      const press = async () => {
        await userEvent.click(await button(name));
        if (what === "pause") await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name }));
      };
      await press();
      expect(await screen.findByRole("alert")).toHaveTextContent(`${head}${error}`);
      error = undefined;
      await press();
      await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(`${head}${own}`));
    });
});

describe("a tool that is off for now, elsewhere in the console", () => {
  const tool = (id: string, step: string) => ({ ...plugin(id, step), tabs: [{ key: "overview", label: "Overview", kind: "summary", source: "/v1/pages/overview" }] });
  const extra = {
    "/api/v1/plugins": { plugins: [tool("buckets", "aws-connect"), tool("ec2", "turn-on")] },
    "/api/v1/plugins/now": { lines: ["buckets", "ec2"].map((id) => ({ plugin: id, label: id, tone: "attention", line: `${id} has a line`, numbers: [] })) },
    "/api/v1/plugins/agents": { rows: ["buckets", "ec2"].map((id) => ({ plugin: id, key: "check", label: `${id} check`, tone: "ok", line: "" })) },
    "/api/v1/plugins/buckets/pages/overview": { kind: "summary", title: "Overview", cards: [] }, "/api/v1/plugins/ec2/pages/overview": { kind: "summary", title: "Overview", cards: [] },
  };
  it("the menu, its agents, Home's card and the Now box say so; the other tool's do not", async () => {
    world([{ ...S3, state: "paused" }, EC2], extra);
    openAt("/");
    const menu = await screen.findByRole("navigation", { name: "Main" });
    expect(await within(menu).findByText(OFF_FOR_NOW)).toBeInTheDocument();
    expect(within(menu).getAllByRole("link").filter((a) => a.textContent?.includes(OFF_FOR_NOW)).map((a) => a.textContent)).toEqual([`buckets${OFF_FOR_NOW}`]);
    const agents = await screen.findByRole("navigation", { name: "Agents" });
    expect(within(agents).getAllByRole("img").map((d) => d.getAttribute("aria-label"))).toEqual([OFF_FOR_NOW, "Fine"]);
    expect(within(await screen.findByLabelText("buckets", { selector: "div,section,article" })).getByText(OFF_FOR_NOW)).toBeInTheDocument();
    const now = await screen.findByRole("region", { name: "Now" });
    expect(within(now).getByText(OFF_FOR_NOW)).toBeInTheDocument();
    expect(within(now).queryByText("buckets has a line")).toBeNull();
    expect(within(now).getByText("ec2 has a line")).toBeInTheDocument();
  });

  it("a broken line and agent from before it was off are neither broken nor in need of a look, in the header and on Home", async () => {
    const old = { ...extra,
      "/api/v1/plugins/now": { lines: [{ plugin: "buckets", label: "buckets", tone: "broken", line: "AWS did not answer", numbers: [] }, { plugin: "ec2", label: "ec2", tone: "ok", line: "Fine", numbers: [] }] },
      "/api/v1/plugins/agents": { rows: [{ plugin: "buckets", key: "check", label: "buckets check", tone: "broken", line: "" }] } };
    world([{ ...S3, state: "paused" }, EC2], old);
    const page = openAt("/");
    await waitFor(() => expect(screen.getByTestId("needs-pill")).toHaveTextContent("Nothing needs you"));
    expect(screen.queryByText("buckets is broken.")).toBeNull();
    page.unmount();
    world([S3, EC2], old);   // on again: said as before
    openAt("/");
    await waitFor(() => expect(screen.getByTestId("needs-pill")).toHaveTextContent("Something is broken"));
  });

  it("nobody outside the team, and no console without the page, makes the tools be asked", async () => {
    for (const me of [{ ...SHOWN, roles: ["reader"] }, ADMIN_ME]) {
      const calls = world([S3], { ...extra, "/api/v1/me": me });
      const page = openAt("/");
      await screen.findByRole("navigation", { name: "Main" });
      await waitFor(() => expect(calls.some((c) => c.url === "/api/v1/plugins")).toBe(true));
      expect(calls.some((c) => c.url === PATH)).toBe(false);
      page.unmount();
    }
  });
});

describe("what the server sends is read with care", () => {
  it("only AWS's own page is ever a link; odd rows are dropped or not known", () => {
    expect(awsPage(link("x"))).toBe(link("x"));
    for (const bad of ["javascript:alert(1)", "https://example.com/cloudformation/home?x", "http://us-east-1.console.aws.amazon.com/cloudformation/home?x",
      "https://us-east-1.console.aws.amazon.com.example.com/cloudformation/home?x", 7, null]) expect(awsPage(bad)).toBe("");
    // What our own server and AWS's own links look like: the region's list, one stack in it, and the page that takes a file.
    for (const good of ["#/stacks", "#/stacks?filteringText=tidewater-ec2&filteringStatus=active&viewNested=true", "#/stacks/create/template?stackName=tidewater-s3", "#/stacks/create/review?stackName=tidewater",
      "#/stacks/stackinfo?stackId=arn%3Aaws%3Acloudformation%3Aus-east-1%3A444455556666%3Astack%2Ftidewater%2F1a2b"].map((at) => `https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1${at}`)) {
      expect(awsPage(good)).toBe(good);
      expect(uploadPage(good)).toBe(good);
    }
    // One strict check for every address of AWS: no name or password, no space, no backslash, no other letters.
    for (const bad of ["https://me:secret" + "@us-east-1.console.aws.amazon.com/cloudformation/home?x", "https://us-east-1.console.aws.amazon.com/cloudformation/home?a b", "https://us-east-1.console.aws.amazon.com/cloudformation/home?a\\b",
      "https://us-east-1.console.aws.amazon.com/cloudformation/home?é"]) { expect(awsPage(bad)).toBe(""); expect(uploadPage(bad)).toBe(""); }
    for (const bad of [null, 7, {}, { tool: 5 }]) expect(cleanTool(bad)).toBeNull();
    expect(cleanTool({ tool: "lamps", state: "?" })).toMatchObject({ state: "silent", name: "lamps", stack: null });
    expect(wordsOf({ tool: "constructor", name: "Lamps" }).stops).toBe("Lamps can no longer show or change anything in AWS.");
  });

  it("the open code says agree, not the other word", () => {
    const words = [...Object.values(W), ...Object.values(L)].map((v) => (typeof v === "function" ? (v as (x: never) => string)(["x"] as never) : String(v))).join(" ");
    expect(words.toLowerCase()).not.toMatch(/appro(ve|val)/);
  });
});
