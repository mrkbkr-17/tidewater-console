import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { ADDRESS_PATH, FIND, regionIn, S } from "@/pages/aws-address";
import { P } from "@/pages/sign-in/words";

// Settings > AWS connection, "Your AWS sign-in page" (made-up addresses).

afterEach(() => vi.unstubAllGlobals());

const NONE = { from: "", address: "", region: "", regions: [] };
const TEAM = { from: "admin", address: "https://example.awsapps.com/start", region: "us-east-1", by: "Sam Rivera", at: "2026-12-24T10:00:00Z", regions: [] };
const world = (now: unknown, more: Record<string, Answer> = {}) => mockApi({ "/api/v1/me": { ...ADMIN_ME, aws_address: true }, "/api/v1/plugins": { plugins: [] },
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, [ADDRESS_PATH]: now as Answer, ...more });
const box = () => screen.findByRole("textbox", { name: S.field });
const list = () => screen.getByRole("combobox", { name: S.region });
const press = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));

describe("your AWS sign-in page", () => {
  it("is optional: it says what it is for, and asks nothing before Add; then the three steps, a refusal at its field, and saved shows as saved", async () => {
    let answer: object = { problems: { region: "Pick the region." }, address: "https://example.awsapps.com/start", region: "" };
    const calls = world(NONE, { [`PUT ${ADDRESS_PATH}`]: () => ({ body: answer }) });
    openAt("/settings/aws");
    expect(await screen.findByText(S.what)).toBeVisible();
    expect(screen.getByText(S.notAdded)).toBeVisible();
    expect(screen.queryByRole("textbox", { name: S.field })).toBeNull();
    await press(S.add);
    expect(screen.getByRole("heading", { name: FIND.title })).toBeVisible();
    expect(screen.getByText(FIND.unknown[1])).toBeVisible();
    expect(screen.getByRole("link", { name: "Open IAM Identity Center" })).toHaveAttribute("href", "https://console.aws.amazon.com/singlesignon/");
    await userEvent.type(await box(), "example.awsapps.com/start");
    await press("Save");
    expect(await screen.findByText("Pick the region.")).toBeVisible();
    expect(list()).toHaveFocus();
    expect(await box()).toHaveValue("https://example.awsapps.com/start");
    answer = TEAM;
    await userEvent.selectOptions(list(), "us-east-1");
    await press("Save");
    expect(await screen.findByText(S.added)).toBeVisible();
    expect(screen.getByText(`${S.saved} ${S.safe}`)).toBeVisible();
    expect(screen.getByRole("link", { name: S.open })).toHaveAttribute("href", TEAM.address);
    expect(screen.queryByRole("heading", { name: FIND.title })).toBeNull();
    expect(calls.filter((c) => c.method === "PUT").map((c) => c.body)).toEqual([{ address: "example.awsapps.com/start", region: "", sure: "" },
      { address: "https://example.awsapps.com/start", region: "us-east-1", sure: "" }]);
  });

  it("the region: from the address, else AWS's own file, else the one the tools use as a suggestion", async () => {
    const TOOL = { tool: "buckets", name: "S3", step: "aws-connect", state: "connected", account: "444455556666", region: "eu-west-1", stack: "tidewater-s3", link: "" };
    const TOOLS = { "/api/v1/me": { ...ADMIN_ME, aws_address: true, aws_disconnect_page: true }, "/api/v1/settings/aws/tools": { tools: [TOOL] } };
    world(NONE, TOOLS);
    const page = openAt("/settings/aws#address");
    expect(await box()).toHaveFocus();
    await waitFor(() => expect(list()).toHaveValue("eu-west-1"));
    expect(screen.getByText(`${S.whereRegion} ${S.fromTools} ${S.other}`)).toBeVisible();
    await userEvent.type(await box(), "https://d-1.portal.eu-south-2.app.aws");
    expect(list()).toHaveValue("eu-south-2");
    expect(list()).toBeDisabled();
    page.unmount();
    world({ ...NONE, known_region: "us-west-2" }, TOOLS);
    openAt("/settings/aws#address");
    await box();
    expect(list()).toHaveValue("us-west-2");
    expect(screen.getByText(`${S.whereRegion} ${S.fromFile} ${S.other}`)).toBeVisible();
    expect(regionIn("https://d-1.us-west-2.portal.amazonaws.com")).toBe("us-west-2");
    expect(regionIn("https://example.awsapps.com/start")).toBe("");
  });

  it("saved in the first setup: nothing is typed again; from a tool's setup it says which; from the settings file it is read-only", async () => {
    world({ ...TEAM, from: "setup", by: undefined });
    const page = openAt("/settings/aws");
    expect(await screen.findByText(`${S.inSetup} ${S.safe}`)).toBeVisible();
    expect(screen.getByText("US East (N. Virginia), us-east-1")).toBeVisible();
    await press(S.change);
    expect(await box()).toHaveValue(TEAM.address);
    await press("Cancel");
    expect(screen.queryByRole("textbox", { name: S.field })).toBeNull();
    page.unmount();
    world({ ...TEAM, from: "setup", tool: "buckets", name: "S3 buckets" });
    const second = openAt("/settings/aws");
    expect(await screen.findByText(`${S.withTool("Amazon S3")} ${S.safe}`)).toBeVisible();
    second.unmount();
    world({ ...TEAM, from: "file" });
    openAt("/settings/aws");
    expect(await screen.findByText(`${P.beyond.fileSettings} ${S.safe}`)).toBeVisible();
    for (const name of [S.change, S.remove]) expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("Remove forgets the address, and the page offers to add one", async () => {
    const calls = world(TEAM, { [`POST ${ADDRESS_PATH}/remove`]: NONE });
    openAt("/settings/aws");
    await press(S.remove);
    expect(await screen.findByRole("button", { name: S.add })).toBeVisible();
    expect(screen.getByText(S.removed)).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "POST" && c.url.startsWith(ADDRESS_PATH)).map((c) => c.url)).toEqual([`${ADDRESS_PATH}/remove`]);
  });
});
