import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { mockApi, type Answer } from "@/components/blocks/ops-testkit";
import { CheckChoices, type Choices, type What } from ".";
import { Y } from "./words";
import { said } from "@/test/account";

// The page "Check your choices", against a stand-in for the server (tests/test_setup_choices.py has the real one).

const URL_ = "/api/v1/setup/choices";
const START: Choices = { v: 1, mark: "one", admin: "admin", tools: ["s3", "ec2"], signin: "admin", confirmed: null, each: {
  s3: { level: "manage", region: "us-east-1", account: null, on: false }, ec2: { level: "look", region: "eu-west-1", account: null, on: false } } };
const FACTS = { tools: [{ id: "s3", name: "Amazon S3", levels: [{ value: "manage", title: "Manage", text: "It can’t open your files." }] },
  { id: "ec2", name: "Amazon EC2", levels: [{ value: "look", title: "View", text: "It can change nothing." }, { value: "basic", title: "Operate", text: "" }] }] };

function server(start: Partial<Choices> = {}, more: Record<string, Answer> = {}) {
  const at = { now: { ...START, ...start } };
  const calls = mockApi({ [URL_]: () => ({ body: at.now }), "/api/v1/setup/tool-facts": FACTS, "/api/v1/setup/tool-install": { here: true, running: false, tools: [] },
    "/api/v1/signin-choice": { choice: null, on: false, from_settings: false },
    ["POST " + URL_ + "/confirm"]: (_u: string, b: unknown) => ((b as { mark: string }).mark === at.now.mark
      ? { body: (at.now = { ...at.now, confirmed: "2026-12-26T20:00:00Z" }) } : { status: 409, body: { error: "Your choices changed.", why: "changed" } }), ...more });
  return { at, confirms: () => calls.filter((c) => c.method === "POST").map((c) => c.body) };
}
const Where = () => { const l = useLocation(); return <output>{l.pathname + l.search + l.hash}</output>; };
const show = (page: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{page}<Where /></MemoryRouter></QueryClientProvider>);
afterEach(() => vi.unstubAllGlobals());

it("shows the new list when the choices changed since, and confirms only that", async () => {
  const s = server();
  const done = vi.fn();
  show(<CheckChoices onConfirmed={done} onChange={() => {}} />);
  await screen.findByText("Amazon S3 and Amazon EC2");
  s.at.now = { ...START, mark: "two", tools: ["s3"], each: { s3: START.each.s3 } };
  await userEvent.click(screen.getByRole("button", { name: Y.confirm }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your choices changed.");
  await waitFor(() => expect(screen.queryByText("Amazon S3 and Amazon EC2")).toBeNull());
  expect(done).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: Y.confirm }));
  await waitFor(() => expect(done).toHaveBeenCalledTimes(1));
  expect(s.confirms()).toEqual([{ mark: "one" }, { mark: "two" }]);
});

it("no tool is a choice too", async () => {
  server({ tools: [], each: {} });
  show(<CheckChoices onConfirmed={() => {}} onChange={() => {}} />);
  expect(await screen.findByText(Y.rows.tools[1])).toBeInTheDocument();
  expect(screen.getByText(Y.happens.none)).toBeInTheDocument();
});

it("the page confirms the list it shows", async () => {
  const s = server();
  const done = vi.fn(), change = vi.fn<(w: What) => void>();
  show(<CheckChoices onConfirmed={done} onChange={change} />);
  await userEvent.click(await screen.findByRole("button", { name: "Change: Tools" }));
  expect(change).toHaveBeenCalledWith("tools");
  await userEvent.click(screen.getByRole("button", { name: Y.confirm }));
  await waitFor(() => expect(done).toHaveBeenCalled());
  expect(s.confirms()).toEqual([{ mark: "one" }]);
});

it("says what each tool may do, the region and the account, and how many visits to AWS follow; the region has its own card", async () => {
  const s = server({}, { "/api/v1/setup/aws-account": { number: "444455556666" }, ["PATCH " + URL_]: (_u: string, b: unknown) => ({ body: { ...START, each: Object.fromEntries(Object.entries(START.each).map(([id, e]) => [id, { ...e, ...(b as { each: Record<string, object> }).each[id] }])) } }) });
  show(<CheckChoices onConfirmed={() => {}} onChange={() => {}} />);
  expect(await screen.findByText("Amazon EC2: what it may do")).toBeVisible();
  expect(document.body).toHaveTextContent("View. It can change nothing.");
  expect(screen.getByRole("img", { name: said("4444 5555 6666") })).toBeVisible();
  expect(screen.getByText(/That is 2 short visits/)).toBeVisible();
  expect(screen.getByText(/^This installs Tidewater for Amazon S3 and Tidewater for Amazon EC2 on this computer\./)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Change: Region" }));
  await userEvent.selectOptions(await screen.findByRole("combobox"), "eu-west-1");
  await userEvent.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(s.confirms).toBeDefined());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.body).toHaveTextContent("eu-west-1");
});

it("a tool that is on this computer already is not installed again: only the others are named", async () => {
  const has = (...ids: string[]) => ({ "/api/v1/setup/tool-install": { here: true, running: false, tools: ids.map((id) => ({ id, name: id, package: "tidewater-" + id, state: "installed" })) } });
  server({}, has("s3"));
  const { unmount } = show(<CheckChoices onConfirmed={() => {}} onChange={() => {}} />);
  expect(await screen.findByText(/^This installs Tidewater for Amazon EC2 on this computer\./)).toBeVisible();
  unmount();
  server({}, has("s3", "ec2"));
  show(<CheckChoices onConfirmed={() => {}} onChange={() => {}} />);
  expect(await screen.findByText(/That is 2 short visits/)).toBeVisible();   // AWS is still to do
  expect(screen.queryByText(/^This installs/)).toBeNull();
});

it("one tool that is added later: its region, account and sign-in are facts, and nothing but the tool is asked", async () => {
  server({ later: true, each: { ...START.each, s3: { level: "manage", region: "us-east-1", account: "444455556666", on: true } } }, { "/api/v1/setup/aws-account": { number: "444455556666" } });
  show(<CheckChoices onConfirmed={() => {}} onChange={() => {}} />);
  expect(await screen.findByRole("heading", { name: Y.titleOne })).toBeVisible();
  expect(screen.getByText(Y.rows.accountOne)).toBeVisible();
  expect(screen.getByText(Y.rows.regionOne)).toBeVisible();
  expect(screen.queryByRole("button", { name: /^Change/ })).toBeNull();
});
