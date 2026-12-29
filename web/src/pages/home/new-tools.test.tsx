import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";

// Home's rows for the tools that became ready to add. All data made up.

const LAMPS = { id: "lamps", name: "Lamps (made up)", version: "1", answering: true, section: { label: "Lamps" },
  tabs: [{ key: "o", label: "Overview", kind: "summary", source: "/v1/pages/o" }], request_types: [], agents: [], now_checks: [] };
const tool = (id: string, name: string) => ({ id, ids: [id], name, what: "", version: "1", state: "available", steps: [], apt: `tidewater-${id}`, page: { name, line: "Made up", does: [] } });
const TOOLS = [tool("ec2", "Tidewater for Amazon EC2"), tool("ledger", "Ledger"), tool("s3", "Tidewater for Amazon S3")];
const DISMISS = "POST /api/v1/setup/tool-install/dismiss";
const api = (fresh?: string[], more: Record<string, unknown> = {}) => mockApi({
  "/api/v1/plugins": { plugins: [LAMPS], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/plugins/lamps/pages/o": { contract: "v1", kind: "summary", title: "Lamps", cards: [] },
  "/api/v1/catalog": { source: "built-in", tools: TOOLS, ...(fresh && { new: fresh }) }, [DISMISS]: { dismissed: "ec2" }, ...more });
const card = () => screen.findByRole("region", { name: "New tools" });

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

it("one row for each, before the tools' cards, with the way to its page, and counted nowhere", async () => {
  api(["ec2", "ledger"]);
  openAt("/");
  const rows = within(await card()).getAllByRole("listitem");
  expect(rows.map((r) => r.textContent)).toEqual(["Tidewater for Amazon EC2 is ready to addDismissSee the tool", "Tidewater Ledger is ready to addDismissSee the tool"]);
  expect(within(rows[0]).getByRole("link", { name: /^See the tool/ })).toHaveAttribute("href", expect.stringMatching(/\/tools\/ec2$/));
  await screen.findByLabelText("Lamps");
  expect([...document.querySelectorAll("[data-card]")].map((e) => e.getAttribute("data-card")).slice(0, 6)).toEqual(["needs", "week", "now", "new-tools", "numbers", "tool:lamps"]);
  expect(await screen.findByText("Nothing needs you right now.")).toBeInTheDocument();
});

it("Dismiss takes that row away, then the card; a failure is said on its row", async () => {
  let fails = true;
  const calls = api(["ec2", "ledger"], { [DISMISS]: () => (fails ? { status: 500, body: { error: "Could not be saved." } } : { body: {} }) });
  openAt("/");
  const press = async (name: string) => userEvent.click(within(await card()).getByRole("button", { name: `Dismiss: ${name}` }));
  await press("Tidewater for Amazon EC2");
  expect(await within(await card()).findByRole("alert")).toHaveTextContent("Could not be saved.");
  fails = false;
  await press("Tidewater for Amazon EC2");
  await waitFor(() => expect(screen.queryByText("Tidewater for Amazon EC2", { selector: "b" })).toBeNull());
  expect(calls.filter((c) => c.method === "POST").map((c) => c.body)).toEqual([{ tool: "ec2" }, { tool: "ec2" }]);
  await press("Tidewater Ledger");
  await waitFor(() => expect(screen.queryByRole("region", { name: "New tools" })).toBeNull());
});

it("no new tool, no card", async () => {
  api();
  openAt("/");
  await screen.findByLabelText("Lamps");
  expect(screen.queryByRole("region", { name: "New tools" })).toBeNull();
});
