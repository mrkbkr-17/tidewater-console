import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, type Answer } from "@/components/blocks/ops-testkit";
import { DetailView } from "@/components/blocks/plugin-kit";
import { cleanPage } from "@/lib/page-shape";
import type { PageDoc } from "@/lib/plugins";

// "Steps on AWS" that a tool sends (contract section 4), against made-up answers.

afterEach(() => vi.unstubAllGlobals());

const MANAGED = "444455556666", MAIN = "111122223333", AT = "https://eu-west-1.console.aws.amazon.com/ec2/home?region=eu-west-1#Instances:";
const STEPS = { version: 1, account: "managed", line: "Only servers with this tag.", undo: "To undo it, remove the tag.", message: "Could you add a tag?",
  steps: [{ title: "Open the server in AWS", line: "It is called `reports-1`.", button: { label: "Open the server in AWS", url: AT } },
    { title: "Type these two", copy: [{ label: "Key", text: "ManagedBy" }, { label: "Value", text: "tidewater-ec2" }] },
    { title: "Come back here", check: { label: "Check it now", open: "/v1/pages/tag?check=1" } }] };
const page = (more: object = {}, doc: object = {}) => cleanPage({ kind: "detail", title: "Add the tag", facts: [{ label: "In AWS", value: "Add it by hand" }], aws_steps: { ...STEPS, ...more }, ...doc }) as PageDoc;
function draw(doc: PageDoc, answers: Record<string, Answer> = {}) {
  const calls = mockApi({ "/api/v1/setup/aws-accounts": { v: 1, managed: MANAGED, tools: {}, sign_in: MAIN },
    "POST /api/v1/setup/aws-link": (_u: string, b: unknown) => ({ body: { v: 1, kind: "both", open: "https://example.awsapps.com/start/#/console?x=" + (b as { account: string }).account, page: (b as { to: string }).to, portal: "https://example.awsapps.com/start" } }), ...answers });
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><DetailView doc={doc} run={() => {}} plugin="ec2" source="/v1/pages/tag" lead /></MemoryRouter></QueryClientProvider>);
  return calls;
}
const card = () => screen.findByTestId("aws-steps");

describe("steps on AWS that a tool sends", () => {
  it("names the account on top, leads through the sign-in page, and draws nothing else of the page", async () => {
    const calls = draw(page());
    expect(await card()).toHaveTextContent("Use this AWS account4444 5555 6666AWS shows the number at the top right.");
    expect(await screen.findByRole("link", { name: "Open the server in AWS" })).toHaveAttribute("href", "https://example.awsapps.com/start/#/console?x=" + MANAGED);
    expect(calls.find((c) => c.url.endsWith("/aws-link"))!.body).toMatchObject({ page: "tool", to: AT, account: MANAGED });
    expect(screen.getByText("reports-1").tagName).toBe("CODE");
    expect(await card()).toHaveTextContent("To undo it, remove the tag.");
    expect(screen.queryByText("Add it by hand")).toBeNull();
    expect(screen.queryByRole("button", { name: /Show me how/ })).toBeNull();
  });

  it("a step's own why stands under its title, and only there", async () => {
    draw(page({ steps: [{ title: "Open it", why: "A made-up reason for `reports-1`.", line: "Do this." }, { title: "Then this" }] }));
    expect(await card()).toHaveTextContent(/Open it ?A made-up reason for reports-1\. ?Do this\./);
    expect(screen.getAllByTestId("step-why")).toHaveLength(1);
  });

  it("a link on a page opens another page's steps in a card, as S3's Turn off MFA delete does", async () => {
    const link = { key: "mfa-delete", label: "Turn off MFA delete", open: "/v1/pages/buckets/reports/mfa-delete" };
    draw(cleanPage({ kind: "detail", title: "reports", facts: [], links: [link] }) as PageDoc, { "/api/v1/plugins/ec2/pages/buckets/reports/mfa-delete": { kind: "detail", title: link.label, facts: [], aws_steps: { ...STEPS, account_line: "Sign in as the root user." } } });
    await userEvent.click(screen.getByRole("button", { name: link.label }));
    expect(await within(await screen.findByRole("dialog", { name: link.label })).findByTestId("aws-steps")).toHaveTextContent("Sign in as the root user.");
  });

  it("Check it now draws the tool's new answer when the tool says it is done", async () => {
    const calls = draw(page(), { "/api/v1/plugins/ec2/pages/tag?check=1": { kind: "detail", title: "Tag", facts: [] } });
    await userEvent.click(await screen.findByRole("button", { name: "Check it now" }));
    expect(calls.some((c) => c.url.endsWith("/pages/tag?check=1"))).toBe(true);
  });

  it("somebody who is no admin is told no number: the tool's own, else words; the button opens AWS's page itself", async () => {
    draw(page(), { "/api/v1/me": { ...ADMIN_ME, roles: ["reader"] }, "POST /api/v1/setup/aws-link": () => ({ status: 403, body: { error: "No." } }) });
    expect(await card()).toHaveTextContent("Use this AWS accountThe one Tidewater manages");
    expect(await screen.findByRole("link", { name: "Open the server in AWS" })).toHaveAttribute("href", AT);
  });

  it("the main account: both numbers, and the step it does not work in", async () => {
    draw(page({ account: "main" }));
    expect(await card()).toHaveTextContent("Use your main AWS account1111 2222 3333Your AWS sign-in is in this account, so it’s usually the main one. This step doesn’t work in 4444 5555 6666, the account Tidewater manages.");
  });

  it("the main account is not said twice when it is the one Tidewater manages", async () => {
    draw(page({ account: "main" }), { "/api/v1/setup/aws-accounts": { v: 1, managed: MAIN, tools: {}, sign_in: MAIN } });
    expect(await card()).not.toHaveTextContent("This step doesn’t work");
  });

  it("with only the sign-in page known, the account is chosen there first", async () => {
    draw(page(), { "POST /api/v1/setup/aws-link": { v: 1, kind: "portal", open: AT, page: AT, portal: "https://example.awsapps.com/start" } });
    expect(await screen.findByRole("link", { name: "Open your AWS sign-in page" })).toHaveAttribute("href", "https://example.awsapps.com/start");
    expect(within(await card()).getAllByRole("listitem")).toHaveLength(4);
  });

  it.each([[{ account: "other" }], [{ version: 2 }], [{ steps: [{ title: "One" }, { line: "no title" }] }], [{ steps: [] }]])("a list it can't read is not drawn, and the facts say it: %j", (more) => {
    draw(page(more));
    expect(screen.getByText("Add it by hand")).toBeInTheDocument();
    expect(screen.queryByTestId("aws-steps")).toBeNull();
  });

  it("an address that is not AWS's console is plain words", async () => {
    draw(page({ steps: [{ title: "Open it", button: { label: "Open the page", url: "https://console.aws.amazon.com.example.com/" } }] }));
    expect(within(await card()).getByText("Open the page")).toBeInTheDocument();
    expect(within(await card()).queryByRole("link")).toBeNull();
  });
});
