import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { mainAccount } from "./HomeAccount";

// The AWS account on Home: the server's, once under the title, and on a tool's card only when that tool is connected to another. All made up.

const AT = "/api/v1/settings/aws/tools";
const ADMIN = { ...ADMIN_ME, aws_disconnect_page: true };
const KILN = { id: "kiln", name: "Tidewater Kiln", version: "1.0.0", answering: true, section: { label: "Kiln" }, setup_page: true,
  tabs: [{ key: "overview", label: "Overview", kind: "summary", source: "/v1/pages/overview" }], request_types: [], agents: [], now_checks: [] };
const STACK = { account: "444455556666", region: "us-east-1", stack: "tidewater-kiln", link: "" };
const ROW = { tool: "kiln", name: "Kiln", step: "turn-on" };
const named = (id: string, label: string) => ({ ...KILN, id, name: "Tidewater " + label, section: { label } });
const PAGE = { contract: "v1", kind: "summary", title: "Kiln", hero: { label: "Pots", value: 3 }, line: "3 pots in this AWS account." };
function show(row: object | object[], me: object = ADMIN, plugins: { id: string }[] = [KILN]) {
  const calls = mockApi({ "/api/v1/me": me, "/api/v1/plugins": { plugins, registered: plugins.map((p) => ({ id: p.id, state: "ok" })), folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] },
    "/api/v1/catalog": { tools: [] }, "/api/v1/setup/tools": { tools: Object.fromEntries(plugins.map((p) => [p.id, { on: true, name: p.id }])), runs: true },
    ...Object.fromEntries(plugins.map((p) => ["/api/v1/plugins/" + p.id + "/pages/overview", PAGE])), [AT]: { tools: [row].flat() } });
  openAt("/");
  return calls;
}
const card = async () => within(await screen.findByLabelText("Kiln"));

beforeEach(() => sessionStorage.setItem("tw_first_run_shown", "1"));
afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

it.each([["connected"], ["paused"]])("a tool that is %s: its account once under the title, in fours and read digit by digit, not on the card", async (state) => {
  show({ ...ROW, ...STACK, state });
  const top = await screen.findByTestId("home-account");
  expect(top).toHaveTextContent("AWS account4444 5555 6666Copy");
  expect(within(top).getByRole("img", { name: "AWS account 4 4 4 4 5 5 5 5 6 6 6 6" })).toBeVisible();
  expect(await (await card()).findByText("Pots")).toBeVisible();
  expect(screen.queryByTestId("card-account")).toBeNull();
});

it("Copy takes the twelve digits without the gaps", async () => {
  const user = userEvent.setup();
  show({ ...ROW, ...STACK, state: "connected" });
  await user.click(await screen.findByRole("button", { name: "Copy AWS account" }));
  expect(await navigator.clipboard.readText()).toBe("444455556666");
  expect(screen.getByText("Copied AWS account.")).toBeInTheDocument();
});

it("three tools, one of them in another account from before: the number once, and that one card says its own", async () => {
  const row = (tool: string, account: string) => ({ ...ROW, ...STACK, tool, name: tool, account, state: "connected" });
  show([row("loom", "111122223333"), row("kiln", "444455556666"), row("press", "444455556666")], ADMIN, [named("loom", "Loom"), KILN, named("press", "Press")]);
  expect(await screen.findByTestId("home-account")).toHaveTextContent("4444 5555 6666");
  expect(await within(await screen.findByLabelText("Loom")).findByTestId("card-account")).toHaveTextContent("AWS account1111 2222 3333");
  expect(screen.getAllByTestId("card-account")).toHaveLength(1);
});

it("the account most tools work in; the first when as many work in another; none without a connected tool", () => {
  expect(mainAccount(new Map([["a", "1"], ["b", "2"], ["c", "2"]]))).toBe("2");
  expect(mainAccount(new Map([["a", "1"], ["b", "2"]]))).toBe("1");
  expect(mainAccount(new Map())).toBe("");
});

it.each([
  ["disconnected, its old stack still in AWS", { ...ROW, state: "not-connected", left: STACK }],
  ["that did not answer", { ...ROW, state: "no-answer", error: "Kiln did not answer." }],
  ["whose account is no account number", { ...ROW, ...STACK, account: "Lab", state: "connected" }],
])("a tool %s: no account on Home", async (_n, row) => {
  const calls = show(row);
  await waitFor(() => expect(calls.some((c) => c.url === AT)).toBe(true));
  expect(await (await card()).findByText("Pots")).toBeVisible();
  expect((await card()).queryByTestId("card-account")).toBeNull();
  expect(screen.queryByTestId("home-account")).toBeNull();
});

it("somebody who only looks: not asked for, not shown", async () => {
  const calls = show({ ...ROW, ...STACK, state: "connected" }, { ...ADMIN, roles: ["reader"], team_role: null });
  expect(await (await card()).findByText("Pots")).toBeVisible();
  expect((await card()).queryByTestId("card-account")).toBeNull();
  expect(screen.queryByTestId("home-account")).toBeNull();
  expect(calls.some((c) => c.url === AT)).toBe(false);
});
