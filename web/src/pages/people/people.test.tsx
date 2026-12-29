import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { buildNav, buildSections } from "@/shell/nav";
import { groupWords, lastWords } from "./People";
import type { NewAdmins, PeopleDoc, Person } from "./state";
import { P } from "./words";

// Settings > People, the pages under it, and what somebody with no role sees. The rules are the server's: tests/test_people_page.py and
// tests/test_people_groups.py.

const LIST = "/api/v1/people/list", GROUPS = "/api/v1/people/groups", ID = "1a2b3c4d-5e6f-7081-92a3-b4c5d6e7f809";
const person = (id: string, name: string, more: Partial<Person> = {}): Person => ({ id, name, last: 1_700_000_000, me: false, signed_in: false, gone: false, in: ["admins"], ...more });
const ANA = person("u-ana", "Ana Ruiz", { me: true, signed_in: true });
const BEN = person("u-ben", "Ben Okafor", { signed_in: true });
const ERIN = person("u-erin", "Erin Walsh", { last: null });
const FAY = person("u-fay", "Fay Long", { in: [], gone: true });
const DOC: PeopleDoc = { mode: "aws", minutes: 60, read: { state: "read", why: "" }, cut: false, people: [ANA, BEN, ERIN, FAY],
  groups: [{ id: "admins", name: "Tidewater admins", people: 3 }] };
const at = (doc: PeopleDoc, more: Record<string, Answer> = {}) => mockApi({ "/api/v1/plugins": { plugins: [], registered: [] },
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, [LIST]: doc, ...more });
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const open = async (name: RegExp) => { await userEvent.click(await button(name)); return screen.findByRole("dialog"); };
const press = (box: HTMLElement, name: string) => userEvent.click(within(box).getByRole("button", { name }));
const sent = (calls: ReturnType<typeof at>, path: string) => calls.filter((c) => c.method === "POST" && c.url === path).map((c) => c.body);

beforeEach(() => sessionStorage.setItem("tw_first_run_shown", "1"));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); });

describe("the page", () => {
  it("shows the group for admins, who is in it and the admin account", async () => {
    at(DOC);
    openAt("/settings/people");
    const rows = within(await screen.findByRole("list", { name: P.list.title })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual(["Ana RuizAdminsNow", expect.stringMatching(/^Ben OkaforAdmins/), "Erin WalshAdminsNot signed in yet", expect.stringMatching(/^Fay LongNo longer in the AWS group/)]);
    for (const words of [P.group.line, "Tidewater admins", P.account.line, "4 people"]) expect(screen.getByText(words)).toBeVisible();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: P.list.show }), "Admins");
    expect(screen.getByText("3 people")).toBeVisible();
    await userEvent.type(screen.getByRole("searchbox", { name: P.list.find }), "fay");
    expect(screen.getByText(P.list.none)).toBeVisible();
  });

  it.each([["refused", P.noRead.refused], ["none", P.noRead.refused], ["failed", P.noRead.failed]] as const)("says so when AWS gives no list (%s)", async (state, words) => {
    at({ ...DOC, read: { state, why: "" }, groups: DOC.groups.map((g) => ({ ...g, people: null })), people: [{ ...BEN, in: null }] });
    openAt("/settings/people");
    expect(await screen.findByText(words)).toBeVisible();
    expect(screen.getByText(P.noRead.line)).toBeVisible();
    expect(screen.getAllByText(P.notKnown)).toHaveLength(2);
  });

  it("nobody left in the group for admins; a list that is not whole", async () => {
    at({ ...DOC, cut: true, groups: [{ ...DOC.groups[0], people: 0 }] });
    openAt("/settings/people");
    expect(await screen.findByText("No one is in the group Tidewater admins.")).toBeVisible();
    expect(screen.getByText(P.notWhole)).toBeVisible();
    await userEvent.click(await button(P.empty.button));
    expect(await screen.findByRole("heading", { name: P.inaws.title })).toBeVisible();
  });

  it("the admin account only: the way to AWS sign-in, no list and nobody to add", async () => {
    at({ ...DOC, mode: "password", read: null, people: [], groups: [] });
    openAt("/settings/people");
    expect(await screen.findByText(P.alone.title)).toBeVisible();
    expect(await button(P.alone.button)).toBeVisible();
    expect(screen.queryByRole("searchbox", { name: P.list.find })).toBeNull();
    expect(screen.queryByRole("button", { name: P.add })).toBeNull();
  });

  it("puts groups and times in words", () => {
    expect([groupWords({ in: [], gone: false }), groupWords({ in: null, gone: false }), groupWords({ in: ["admins"], gone: true })]).toEqual([P.list.gone, P.notKnown, P.list.gone]);
    const now = new Date(2026, 11, 24, 15, 0).getTime(), ago = (h: number) => lastWords(now / 1000 - h * 3600, now);
    expect([ago(1), ago(20), ago(24 * 5), lastWords(null)]).toEqual(["Today, 14:00", "Yesterday", "Dec 19", "Not signed in yet"]);
  });
});

describe("one person", () => {
  it("says what the group opens, and Sign out now ends their sign-in", async () => {
    const calls = at(DOC, { "POST /api/v1/people/sign-out": { signed_out: true } });
    openAt("/settings/people");
    let box = await open(/^Ana Ruiz/);
    for (const words of ["Last sign-in: now.", P.person.admin[1]("Tidewater admins"), P.person.change("Ana")]) expect(within(box).getByText(words)).toBeVisible();
    await userEvent.keyboard("{Escape}");
    box = await open(/^Ben Okafor/);
    await press(box, P.person.signOut);
    expect(await screen.findByText(P.person.signedOut("Ben"))).toBeVisible();
    expect(sent(calls, "/api/v1/people/sign-out")).toEqual([{ person: "u-ben" }]);
    box = await open(/^Erin Walsh/);
    expect(within(box).getByText(P.person.never)).toBeVisible();
    expect(within(box).queryByRole("button", { name: P.person.signOut })).toBeNull();
  });
});

describe("another group for admins", () => {
  const NEW: NewAdmins = { state: "waiting", name: "New admins", person: "", email: "", said: "" };
  it("goes on to the check, and changes nothing before it", async () => {
    const calls = at(DOC, { [`POST ${GROUPS}/admins/new`]: { saved: true }, [`${GROUPS}/admins/new`]: NEW });
    openAt("/settings/people");
    const box = await open(/^Use another group$/);
    await press(box, P.change.next);
    expect(within(box).getByText(/That isn’t a Group ID/)).toBeVisible();
    await userEvent.type(within(box).getByRole("textbox", { name: P.id }), ID);
    await userEvent.type(within(box).getByRole("textbox", { name: P.name }), "New admins");
    await press(box, P.change.next);
    expect(await screen.findByRole("heading", { name: P.check.title })).toBeVisible();
    expect(sent(calls, GROUPS + "/admins/new")).toEqual([{ group: ID, name: "New admins" }]);
    expect(sent(calls, GROUPS + "/admins")).toEqual([]);
  });

  it.each([["not_in", "AWS didn’t say you’re in New admins."], ["someone_else", "AWS signed in Bo Okafor, not you."], ["failed", P.check.failed]] as const)("%s: says so, and can be checked again", async (state, words) => {
    at(DOC, { [`${GROUPS}/admins/new`]: { ...NEW, state, person: "Bo Okafor", said: "The reason." } });
    openAt("/settings/people/check");
    expect(await screen.findByText(words)).toBeVisible();
    expect(await button(P.check.button)).toBeVisible();
    expect(screen.queryByRole("button", { name: P.check.yes })).toBeNull();
  });

  it("in the group: one press more, and it is used", async () => {
    const calls = at(DOC, { [`${GROUPS}/admins/new`]: { ...NEW, state: "in", person: "Ana Ruiz", email: "ana@example.com" }, [`POST ${GROUPS}/admins`]: { saved: true } });
    openAt("/settings/people/check");
    expect(await screen.findByText("AWS signed you in as Ana Ruiz (ana@example.com).")).toBeVisible();
    await userEvent.click(await button(P.check.yes));
    expect(await screen.findByText("New admins is the group for admins now.")).toBeVisible();
    expect(sent(calls, GROUPS + "/admins")).toEqual([{}]);
    expect(window.location.pathname).toBe("/app/settings/people");
  });

  it("with nothing asked for, the check leads back to People", async () => {
    at(DOC, { [`${GROUPS}/admins/new`]: { state: "none" } });
    openAt("/settings/people/check");
    expect(await screen.findByRole("heading", { name: P.title })).toBeVisible();
  });
});

it("adding or removing someone names the group, and the real time a sign-in lasts", async () => {
  at({ ...DOC, minutes: 45 });
  openAt("/settings/people/in-aws");
  expect(await screen.findByText(/Otherwise they can stay signed in for up to 45 minutes/)).toBeVisible();
  expect(screen.getAllByRole("button", { name: "Copy Tidewater admins" })).toHaveLength(2);
});

describe("who sees the page", () => {
  const settings = (me: object) => buildSections(buildNav(me as never)).find((s) => s.key === "settings")!.tabs.map((t) => t.key);
  it("the console's admins have it in Settings, not sample mode", () => {
    expect(settings(ADMIN_ME)).toContain("people");
    expect(settings({ ...ADMIN_ME, sample: true })).not.toContain("people");
  });

  it("the sample says it has no groups, and the list is not asked for", async () => {
    const calls = at(DOC, { "/api/v1/me": { ...ADMIN_ME, sample: true } });
    openAt("/settings/people");
    expect(await screen.findByText(P.inSample)).toBeVisible();
    expect(calls.some((c) => c.url.startsWith(LIST))).toBe(false);
  });
});
