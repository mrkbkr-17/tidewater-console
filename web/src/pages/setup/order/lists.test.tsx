import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { toolsStandIn } from "@/pages/setup/tools/stand-in";
import { CHOICES, FACTS, INSTALL } from "./state";

// A tool that sends a list for each level (docs/console-plugins.md, "levels"), on the page of a tool that is added later and on the pop-up card.

afterEach(cleanup);
const LINE = { title: "See your servers", text: "" };
const EC2 = { id: "ec2", name: "Amazon EC2", line: "", can: [LINE], cant: [{ title: "See your AWS password", text: "" }], region: { question: "Which region?", lead: "" },
  levels: [{ value: "look", title: "View", text: "It can change nothing.", allows: "The role can only look.", suggested: false, lead: "It sees your servers.", list: [{ name: "Costs", text: "What each server costs." }] },
    { value: "basic", title: "Operate", text: "Also on and off.", allows: "", suggested: true, lead: "Everything in “View”, and:", list: [{ name: "On and off times", text: "" }], end: "It can’t delete anything." }],
  never: [{ name: "Remove a running server", text: "" }], aws: ["AWS lets it do a little more."] };

function server(each: { level: string | null; region: string | null }, later = false) {
  const side = toolsStandIn({ entered: null });
  mockApi({ ...side.answers, "/api/v1/setup/aws-account": { number: "444455556666" }, "/api/v1/plugins": { plugins: [], registered: [] }, "/api/v1/setup/steps": { phase: "done", steps: [], pending: 0, waiting: [] },
    "/api/v1/signin-choice": { choice: null, aws_ready: false, on: false, from_settings: false, problem: "", next: "/app/first-run#start", first_setup: true },
    [CHOICES]: { v: 1, mark: "1", admin: "admin", tools: ["ec2"], signin: "admin", each: { ec2: { ...each, account: null, on: false } }, confirmed: null, begun: true, later },
    [FACTS]: { tools: [EC2] }, [INSTALL]: { here: true, running: false, tools: [{ id: "ec2", state: "available" }] } });
}

it("shows each level's list, what Tidewater never does, and folds away what AWS allows", async () => {
  server({ level: null, region: null }, true);
  openAt("/first-run#may-ec2");
  await screen.findByRole("heading", { level: 1, name: "What may Tidewater do with Amazon EC2?" });
  expect(screen.getByRole("radio", { name: "View" })).toHaveAccessibleDescription("It sees your servers.");
  const table = screen.getByRole("table", { name: "What may Tidewater do with Amazon EC2?" }), row = (name: RegExp) => within(table).getByRole("row", { name });
  expect(within(row(/^Costs/)).getAllByRole("img").map((i) => i.getAttribute("aria-label"))).toEqual(["Yes", "Yes"]);
  expect(within(row(/^On and off times/)).getAllByRole("img").map((i) => i.getAttribute("aria-label"))).toEqual(["No", "Yes"]);
  expect(within(row(/^Remove a running server/)).getAllByText("Never")).toHaveLength(2);
  expect(screen.getByText("What does AWS itself allow?").closest("details")).not.toHaveAttribute("open");
  for (const gone of ["See your servers", "See your AWS password", "It can change nothing.", "The role can only look."]) expect(screen.queryByText(gone)).toBeNull();
});
