import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { dayHour, example, lineOf, placeProblem, NOTHING_TYPED, quietText, readsText, rhythm, saysText, type Choices, type Kind, type TellMe } from "./words";

afterEach(() => vi.unstubAllGlobals());

const EMPTY = { "/api/v1/plugins": { plugins: [] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };
const SAMPLE = { ...ADMIN_ME, sample: true };
const BUDGET: Kind = { id: "budget", tool: "Ledger", title: "Likely over budget", one: "likely over budget", many: "likely over budget", thing: "garden", who: "", money: "about $212 of $200" };
const RISKY: Kind = { id: "risky", tool: "CloudTrail", title: "A risky change was made", one: "risky change", many: "risky changes", thing: "port 22", who: "Sam", money: "" };
const C: Choices = { place: "email", kinds: ["budget", "risky"], things: false, people: false, money: false, often: "hour", at: 8, quiet: true, quiet_from: 22, quiet_until: 7, through: false, zone: "UTC" };
const DOC: TellMe = { shows: "normal", set: true, on: true, choices: C, made_up: { server: "mail.example.com", port: "587", from: "tidewater@example.com", to: "me@example.com" },
  zones: ["UTC", "Berlin"], kinds: 18, suggested: [BUDGET, RISKY], picked: [BUDGET, RISKY], not_sent: 0, last: "Thu 24 Dec, 20:10" };
const AT = "/api/v1/settings/tell-me";
const world = (doc: TellMe, more = {}) => mockApi({ ...EMPTY, "/api/v1/me": SAMPLE, [AT]: doc, [`PUT ${AT}`]: doc, ...more });
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));

describe("the words", () => {
  it("a message holds counts and tool names, and more only when picked", () => {
    expect(example([BUDGET, RISKY], C)).toEqual({ subject: "Tidewater: 2 things need you",
      body: "2 things need you.\n\nLedger: 1 likely over budget\nCloudTrail: 1 risky change\n\nOpen Tidewater on your computer to see more." });
    expect(lineOf(RISKY, { things: true, people: true, money: true })).toBe("CloudTrail: 1 risky change (port 22, by Sam)");
    expect(saysText(C)).toBe("Counts and tool names only");
    expect(quietText({ ...C, through: true })).toBe("22:00 to 07:00 (UTC), but a risky change comes through");
    expect([dayHour({ ...C, at: 3 }), dayHour(C), dayHour({ ...C, quiet_from: 1, quiet_until: 5, at: 3 })]).toEqual([7, 8, 5]);
  });
  it("names the tools that read AWS, each with its rhythm, and EC2's cost only with EC2", () => {
    const [ec2, redshift, trail] = [["ec2", "Amazon EC2"], ["redshift", "Amazon Redshift"], ["cloudtrail", "AWS CloudTrail"]].map(([id, tool]) => ({ id, tool, every_minutes: 60 }));
    const cost = " EC2’s check for idle servers costs about 2 cents a month for each running server.";
    expect([readsText(), readsText([])]).toEqual(["", ""]);
    expect(readsText([ec2, redshift, trail])).toBe(`While this is on, Tidewater reads AWS even when no page is open: Amazon EC2, Amazon Redshift and AWS CloudTrail about once an hour.${cost}`);
    expect(readsText([{ ...ec2, idle_check: false as const }])).toBe("While this is on, Tidewater reads AWS even when no page is open: Amazon EC2 about once an hour.");
    expect(readsText([trail])).toBe("While this is on, Tidewater reads AWS even when no page is open: AWS CloudTrail about once an hour.");
    expect(readsText([{ ...redshift, every_minutes: 1440 }, ec2, trail])).toBe(`While this is on, Tidewater reads AWS even when no page is open: Amazon EC2 and AWS CloudTrail about once an hour, and Amazon Redshift about once a day.${cost}`);
    expect([90, 240, 1440, 2880, 10080].map(rhythm)).toEqual(["about every 90 minutes", "about every 4 hours", "about once a day", "about every 2 days", "about once a week"]);
  });
  it("says what is missing where a message goes", () => {
    expect(placeProblem("email", NOTHING_TYPED)).toBe("Type the email address to send to.");
    expect(placeProblem("slack", { ...NOTHING_TYPED, slack: "http://x" })).toContain("https://");
    expect(placeProblem("teams", { ...NOTHING_TYPED, teams: "https://example.com/x" })).toBe("");
  });
});

describe("Settings > Tell me", () => {
  it("for somebody who is not on the console team asks nothing", async () => {
    const calls = mockApi({ ...EMPTY, "/api/v1/me": { ...ADMIN_ME, roles: ["reader"], team_role: "" } });
    openAt("/settings/tell-me");
    await screen.findByRole("main");
    await waitFor(() => expect(calls.some((c) => c.url === "/api/v1/plugins")).toBe(true));
    expect(calls.some((c) => c.url.includes("tell-me"))).toBe(false);
  });

  it("shows the choices and the last message", async () => {
    world(DOC);
    openAt("/settings/tell-me");
    expect(await screen.findByText("Email to me@example.com, through mail.example.com")).toBeInTheDocument();
    expect(screen.getByText("2 of 18 kinds: likely over budget, a risky change was made")).toBeInTheDocument();
    expect(screen.getByText("Last message: Thu 24 Dec, 20:10 UTC")).toBeInTheDocument();
    expect(screen.getByText(/Nothing is sent from here/)).toBeInTheDocument();
  });

  it("the setup goes through its four steps, and what is typed never leaves the page", async () => {
    const calls = world({ ...DOC, shows: "empty", set: false, on: false, last: null });
    openAt("/settings/tell-me");
    await userEvent.click(await screen.findByRole("button", { name: "Set it up" }));
    expect(screen.getByTestId("sample-note")).toHaveTextContent("not kept");
    await press("Continue");
    expect(screen.getByRole("alert")).toHaveTextContent("Type the email address to send to.");
    await userEvent.type(screen.getByLabelText("Send to"), "typed-to@example.com");
    await userEvent.type(screen.getByLabelText("Send from"), "typed-from@example.com");
    await userEvent.type(screen.getByLabelText("Mail server"), "typed.example.com");
    await userEvent.type(screen.getByLabelText("Password"), "typed-secret");
    await press("Continue");
    await userEvent.selectOptions(screen.getByLabelText("Until"), "22");
    await press("Continue");
    expect(screen.getByRole("alert")).toHaveTextContent("same time");
    await userEvent.selectOptions(screen.getByLabelText("Until"), "7");
    await press("Continue");
    await userEvent.click(screen.getByRole("checkbox", { name: /Amounts/ }));
    expect(screen.getByTestId("message")).toHaveTextContent("about $212 of $200");
    await press("Continue");
    expect(screen.getByTestId("message")).toHaveTextContent("typed-to@example.com");
    await press("Yes, send this test");
    await press("It arrived, turn it on");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const sent = calls.filter((c) => c.method !== "GET");
    expect(sent.map((c) => c.body)).toEqual([{ choices: { ...C, money: true }, on: true }]);
    expect(JSON.stringify(calls)).not.toMatch(/typed/);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(/typed/);
  });

  it("with something wrong the password is typed again before a test goes through", async () => {
    world({ ...DOC, shows: "wrong", not_sent: 2 });
    openAt("/settings/tell-me");
    expect(await screen.findByText("The last 2 messages could not be sent")).toBeInTheDocument();
    await press("Send a test");
    await press("Yes, send this test");
    expect(screen.getByText("The test was not sent")).toBeInTheDocument();
    await press("Check what I typed");
    await press("Continue");
    expect(screen.getByText("Type the password.")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Password"), "x");
    await press("Continue");
    await press("Yes, send this test");
    expect(screen.getByText("The mail server took the test")).toBeInTheDocument();
  });

  it("telling about one more kind shows the words first; stopping works at once", async () => {
    const row = { suggested: true, mute: false };
    const calls = world(DOC, { [`${AT}/kinds`]: { rows: [{ ...BUDGET, ...row, on: true }, { ...RISKY, ...row, on: false }], total: 18, from: 1, to: 8, page: 1, show: "all", counts: { all: 18, on: 1, off: 17 }, silent_tool: null, silent_on: false },
      [`PUT ${AT}/kinds/`]: DOC });
    openAt("/settings/tell-me/kinds");
    await userEvent.click(await screen.findByRole("button", { name: "Tell me: A risky change was made" }));
    expect(screen.getByTestId("message")).toHaveTextContent("CloudTrail: 1 risky change");
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    await press("Yes, tell me");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await press("Stop: Likely over budget");
    await waitFor(() => expect(calls.filter((c) => c.method === "PUT").map((c) => [c.url, c.body])).toEqual([[`${AT}/kinds/risky`, { on: true }], [`${AT}/kinds/budget`, { on: false }]]));
    await press("Next");
    await waitFor(() => expect(calls.some((c) => c.url === `${AT}/kinds?page=2`)).toBe(true));
    await userEvent.type(screen.getByRole("searchbox"), "disk");
    await waitFor(() => expect(calls.some((c) => c.url === `${AT}/kinds?q=disk`)).toBe(true));
  });

  it("a message that was not sent opens with what it would have said", async () => {
    world({ ...DOC, shows: "wrong", not_sent: 2 }, { [`${AT}/sent`]: { rows: [{ id: 0, when: "Thu 24 Dec, 20:10", test: false, failed: true, parts: [{ tool: "Amazon S3", n: 2, words: "failed backups" }] }],
      total: 1, from: 1, to: 1, page: 1, show: "bad", counts: { all: 2316, ok: 2300, bad: 2, test: 7 } } });
    openAt("/settings/tell-me/sent?show=bad");
    await userEvent.click(await screen.findByRole("button", { name: /Open the message of/ }));
    expect(screen.getByTestId("message")).toHaveTextContent("2 things need you. Amazon S3: 2 failed backups");
    expect(screen.getByText("It would have said:")).toBeInTheDocument();
  });
});

describe("a real console", () => {
  const { made_up: _, ...rest } = DOC;
  const REAL: TellMe = { ...rest, example: false, where: { server: "mail.example.com", port: "587", from: "from@example.com", to: "to@example.com", user: "to@example.com" }, changed: { by: "Pat", when: "Fri 25 Dec, 12:00" } };
  const EMPTY_REAL: TellMe = { ...REAL, shows: "empty", set: false, on: false, where: null, last: null, changed: null };
  const real = (doc: TellMe, more = {}) => mockApi({ ...EMPTY, [AT]: doc, [`PUT ${AT}`]: doc, ...more });
  const fill = async () => {
    for (const [label, words] of [["Send to", "to@example.com"], ["Send from", "from@example.com"], ["Mail server", "mail.example.com"], ["Name you sign in with", "to@example.com"], ["Password", "typed-secret"]])
      { const box = screen.getByLabelText(label); await userEvent.clear(box); await userEvent.type(box, words); }
  };

  it("has no word of the sample, and says who changed it last", async () => {
    real(REAL);
    openAt("/settings/tell-me");
    expect(await screen.findByText("Email to to@example.com, through mail.example.com")).toBeInTheDocument();
    expect(screen.getByText("Last changed by Pat, Fri 25 Dec, 12:00 UTC.")).toBeInTheDocument();
    expect(screen.queryByText(/Made-up data|What the sample shows|Nothing is sent from here/)).toBeNull();
  });

  it("says near the switch which tools read AWS, on and off, and nothing when none does", async () => {
    const reads = [{ id: "ec2", tool: "Amazon EC2", every_minutes: 60 }], said = "While this is on, Tidewater reads AWS even when no page is open: Amazon EC2 about once an hour. EC2’s check for idle servers costs about 2 cents a month for each running server.";
    real({ ...REAL, reads });
    let page = openAt("/settings/tell-me");
    expect(await screen.findByTestId("reads")).toHaveTextContent(said);
    page.unmount();
    real({ ...REAL, on: false, reads });
    page = openAt("/settings/tell-me");
    expect(await screen.findByText(/Your choices are kept/)).toHaveTextContent(said);
    page.unmount();
    real({ ...REAL, reads: [] });
    openAt("/settings/tell-me");
    await screen.findByRole("button", { name: "Turn off for now" });
    expect(screen.queryByText(/While this is on/)).toBeNull();
  });

  it.each([[["budget"], "about 1 kind of thing."], [["budget", "risky"], "about 2 kinds of things."]])("the last step of the setup counts %j and says who reads AWS", async (kinds, words) => {
    real({ ...EMPTY_REAL, choices: { ...C, kinds }, reads: [{ id: "cloudtrail", tool: "AWS CloudTrail", every_minutes: 1440 }] }, { [`POST ${AT}/test`]: { took: true, use: "w" } });
    openAt("/settings/tell-me");
    await userEvent.click(await screen.findByRole("button", { name: "Set it up" }));
    await fill();
    for (let i = 0; i < 3; i++) await press("Continue");
    await press("Yes, send this test");
    expect(await screen.findByText(`At most one message an hour, ${words}`)).toBeInTheDocument();
    expect(screen.getByText("While this is on, Tidewater reads AWS even when no page is open: AWS CloudTrail about once a day.")).toBeInTheDocument();
  });

  it("is on only after a test went out; the password goes with the test alone", async () => {
    const calls = real(EMPTY_REAL, { [`POST ${AT}/test`]: { took: true, use: "word-1" } });
    openAt("/settings/tell-me");
    await userEvent.click(await screen.findByRole("button", { name: "Set it up" }));
    expect(screen.getByText("The password stays on this computer and is not shown again. Nothing is sent yet.")).toBeInTheDocument();
    expect(screen.queryByTestId("sample-note")).toBeNull();
    await fill();
    await press("Continue");
    await press("Continue");
    await userEvent.click(screen.getByRole("checkbox", { name: /Names of people, and amounts/ }));
    expect(screen.getByRole("checkbox", { name: /Names of servers/ })).toBeChecked();
    await press("Continue");
    expect(calls.every((c) => c.method === "GET")).toBe(true);
    await press("Yes, send this test");
    await userEvent.click(await screen.findByRole("button", { name: "It arrived, turn it on" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const sent = calls.filter((c) => c.method !== "GET");
    expect(sent.map((c) => c.url)).toEqual([`${AT}/test`, AT]);
    expect(sent[0].body).toEqual({ place: "email", home: false, plain: false,
      typed: { to: "to@example.com", from: "from@example.com", server: "mail.example.com", port: "587", user: "to@example.com", pass: "typed-secret" } });
    expect(sent[1].body).toEqual({ choices: { ...C, things: true, people: true, money: true }, on: true, use: "word-1" });
  });

  it("asks before a server on the home network and before sending without encryption", async () => {
    const calls = real(EMPTY_REAL, { [`POST ${AT}/test`]: (_u: string, b: { home: boolean; plain: boolean }) => ({ body: !b.home ? { took: false, why_key: "home", why: "This mail server is on your own network." }
      : !b.plain ? { took: false, why_key: "plain", why: "Your mail server does not offer encryption." } : { took: true, use: "w" } }) });
    openAt("/settings/tell-me");
    await userEvent.click(await screen.findByRole("button", { name: "Set it up" }));
    await fill();
    for (let i = 0; i < 3; i++) await press("Continue");
    await press("Yes, send this test");
    expect(await screen.findByText("This mail server is on your own network.")).toBeInTheDocument();
    await press("Use this server");
    expect(await screen.findByText(/anyone between this computer and the mail server can read the password/)).toBeInTheDocument();
    await press("Send without encryption");
    expect(await screen.findByText("The mail server took the test")).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "POST").map((c) => [(c.body as { home: boolean }).home, (c.body as { plain: boolean }).plain])).toEqual([[false, false], [true, false], [true, true]]);
  });

  it("a test to the place that is set carries nothing typed, and a refusal says why", async () => {
    const calls = real(REAL, { [`POST ${AT}/test`]: { took: false, why_key: "silent", why: "Your mail server did not answer.", code: "no connection" } });
    openAt("/settings/tell-me");
    await userEvent.click(await screen.findByRole("button", { name: "Send a test" }));
    await press("Yes, send this test");
    expect(await screen.findByText("Your mail server did not answer.")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({});
  });

  it("says that it went off by itself, here and on Home, with what to do", async () => {
    const off: TellMe = { ...EMPTY_REAL, went_off: true };
    const calls = real(off);
    const page = openAt("/settings/tell-me");
    expect((await screen.findByText("Tell me turned itself off")).closest("[role=status]")).toHaveTextContent("No messages are sent until you set it up again.");
    expect(screen.queryByText("Off: nothing leaves this computer")).toBeNull();
    await press("Set it up again");
    expect(screen.getByText(/If your mail service offers app passwords, use one here/)).toBeInTheDocument();
    await press("Cancel");
    await press("Leave it off");
    expect(screen.getByRole("dialog")).toHaveTextContent("The password or channel address saved for Tell me is deleted from this computer.");
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Leave it off" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PUT").map((c) => c.body)).toEqual([{ forget: true }]));
    page.unmount();
    real(off);
    openAt("/");
    expect(await screen.findByTestId("not-told")).toHaveTextContent("Tell me turned itself off, because its settings file on this computer is damaged.");
    expect(screen.getByRole("link", { name: "See what to do" })).toHaveAttribute("href", expect.stringMatching(/\/settings\/tell-me$/));
    expect(screen.queryByText(/Not here often/)).toBeNull();
  });

  it("says in amber why a message could not be sent, here and on Home", async () => {
    const wrong: TellMe = { ...REAL, shows: "wrong", not_sent: 1, why: "Your mail server did not answer.", why_key: "silent", stopped: false };
    real(wrong);
    const page = openAt("/settings/tell-me");
    expect((await screen.findByText("The last message could not be sent")).closest("[role=status]")).toHaveTextContent("Your mail server did not answer. Tidewater tries again every hour.");
    page.unmount();
    real(wrong);
    openAt("/");
    expect(await screen.findByTestId("not-told")).toHaveTextContent("The last message could not be sent.");
  });
});

describe("Home", () => {
  it("says in amber that messages do not go out", async () => {
    world({ ...DOC, shows: "wrong", not_sent: 2 });
    openAt("/");
    expect(await screen.findByTestId("not-told")).toHaveTextContent("The last 2 messages could not be sent.");
  });
  it("says nothing while messages go out", async () => {
    mockApi({ ...EMPTY, [AT]: { ...DOC, example: false } });
    openAt("/");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByTestId("not-told")).toBeNull();
  });
});
