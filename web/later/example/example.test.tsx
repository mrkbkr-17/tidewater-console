import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { BUCKETS, EXAMPLE_PATH, X } from "./words";

// "Look around with example data" : the page, the New bucket card, the
// way back to setup, and that it shows nothing without a sign-in and asks the console for nothing but who is signed in.

const SETUP = { phase: "done", console_steps: [], steps: [], waiting: [], current: null, pending: 0 };
// hidden: true, since the page under an open card is hidden from a screen reader, and the list is still looked at then.
const names = () => within(screen.getByRole("table", { name: X.buckets, hidden: true })).getAllByRole("row", { hidden: true }).slice(1)
  .map((r) => within(r).getAllByRole("cell", { hidden: true })[0].textContent);
const number = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling?.textContent;

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("Look around with example data", () => {
  it("shows the mockup's page: the bar, the numbers, the six made-up buckets, the pages by name", async () => {
    const calls = mockApi({});
    openAt(EXAMPLE_PATH);
    expect(await screen.findByRole("heading", { name: "Home", level: 1 })).toBeVisible();
    expect(screen.getByRole("note")).toHaveTextContent("Example data. These buckets are made up and nothing here is connected to AWS. Everything works, so try it: changes you make stay in the example and are gone when you leave it.");
    expect(screen.getByText("This is what Tidewater looks like once it’s connected.")).toBeVisible();
    expect([number("Buckets"), number("Stored"), number("This month, so far"), number("Open to the public")]).toEqual(["6", "412 GB", "$9.48", "0"]);
    expect(names()).toEqual(BUCKETS.map((b) => b[0]));
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Name", "Region", "Size", "Who can use it"]);
    const menu = screen.getByRole("list", { name: "Pages" });
    expect(within(menu).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["HHome", "BBuckets", "CCosts", "HHistory", "SSettings"]);
    expect(within(menu).queryByRole("link")).toBeNull();
    expect(screen.getByText("Example data. Not connected to AWS.")).toBeVisible();
    expect(screen.getByText(/^Leaving example data is one click: choose/)).toHaveTextContent("Leaving example data is one click: choose Connect my AWS account. The made-up buckets go away and setup starts where you left it.");
    expect(document.title).toBe("Example data · Tidewater");
    // The page asks the console who is signed in, and nothing else: no tool, no setup step, nothing of AWS.
    expect([...new Set(calls.map((c) => `${c.method} ${c.url}`))]).toEqual(["GET /api/v1/me"]);
  });

  it("makes a bucket in the example only: the form, the plan, then it heads the list", async () => {
    const calls = mockApi({});
    openAt(EXAMPLE_PATH);
    await userEvent.click(await screen.findByRole("button", { name: "New bucket" }));
    const card = await screen.findByRole("dialog", { name: "New bucket" });
    expect(within(card).getByText("Example data. This is the real form, working on made-up buckets. Nothing is made in AWS.")).toBeVisible();
    const name = within(card).getByLabelText("Bucket name");
    expect(name).toHaveValue("example-co-new-project");
    expect(within(within(card).getByLabelText("Region")).getAllByRole("option").map((o) => o.textContent)).toEqual(["us-east-1", "us-west-2", "eu-west-1"]);
    await userEvent.clear(name);
    await userEvent.type(name, "  Example-Co-Maps ");
    await userEvent.selectOptions(within(card).getByLabelText("Region"), "eu-west-1");
    await userEvent.click(within(card).getByRole("button", { name: "See the plan" }));
    expect(within(card).getByText("Example data. Nothing is made in AWS.")).toBeVisible();
    expect(within(card).getByRole("heading", { name: "The plan" })).toBeVisible();
    expect(within(card).getByText("Make the bucket")).toHaveTextContent("Make the bucket example-co-maps");
    expect(within(card).getByText("In eu-west-1. Private, encrypted, versions kept.")).toBeVisible();
    expect(within(card).getByText("Free until you store files in it.")).toBeVisible();
    // Back keeps what was typed; the plan is asked for again.
    await userEvent.click(within(card).getByRole("button", { name: "Back" }));
    expect(within(card).getByLabelText("Bucket name")).toHaveValue("example-co-maps");
    await userEvent.click(within(card).getByRole("button", { name: "See the plan" }));
    await userEvent.click(within(card).getByRole("button", { name: "Agree and make it" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(names()).toEqual(["example-co-maps", ...BUCKETS.map((b) => b[0])]);
    const made = within(screen.getByRole("table", { name: X.buckets })).getAllByRole("row")[1];
    expect(within(made).getAllByRole("cell").map((c) => c.textContent)).toEqual(["example-co-maps", "eu-west-1", "0 GB", "Private"]);
    expect(number("Buckets")).toBe("7");
    expect(calls.every((c) => c.method === "GET" && c.url === "/api/v1/me")).toBe(true);
    // The card opens on an empty form again.
    await userEvent.click(screen.getByRole("button", { name: "New bucket" }));
    expect(within(await screen.findByRole("dialog")).getByLabelText("Bucket name")).toHaveValue("example-co-new-project");
  });

  it.each(["ab", "-starts-with-a-hyphen", "has a space", "ends-", "x".repeat(64), ""])("refuses the name “%s” with the mockup's sentence and makes nothing", async (bad) => {
    mockApi({});
    openAt(EXAMPLE_PATH);
    await userEvent.click(await screen.findByRole("button", { name: "New bucket" }));
    const card = await screen.findByRole("dialog");
    const name = within(card).getByLabelText("Bucket name");
    await userEvent.clear(name);
    if (bad) await userEvent.type(name, bad);
    await userEvent.click(within(card).getByRole("button", { name: "See the plan" }));
    expect(within(card).getByRole("alert")).toHaveTextContent("Use 3 to 63 lowercase letters, numbers and hyphens.");
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(within(card).queryByRole("button", { name: "Agree and make it" })).toBeNull();
    expect(names()).toHaveLength(6);
  });

  it("goes back to setup with one press, and the made-up bucket is gone on the next look", async () => {
    mockApi({ "/api/v1/setup/steps": SETUP });
    const page = openAt(EXAMPLE_PATH);
    await userEvent.click(await screen.findByRole("button", { name: "New bucket" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "See the plan" }));
    await userEvent.click(screen.getByRole("button", { name: "Agree and make it" }));
    await waitFor(() => expect(names()).toHaveLength(7));
    await userEvent.click(screen.getByRole("button", { name: "Connect my AWS account" }));
    await waitFor(() => expect(window.location.pathname).toBe("/app/first-run"));
    await waitFor(() => expect(screen.queryByTestId("example-data")).toBeNull());
    // Nothing kept it: not this browser's storage, not the console.
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("example-co");
    page.unmount();
    openAt(EXAMPLE_PATH);
    await screen.findByRole("heading", { name: "Home", level: 1 });
    expect(names()).toEqual(BUCKETS.map((b) => b[0]));
  });

  it("the browser's Back from the example is the setup page it was opened from", async () => {
    mockApi({ "/api/v1/setup/steps": SETUP });
    window.history.pushState({}, "", "/app/first-run");
    openAt(EXAMPLE_PATH);
    await screen.findByRole("heading", { name: "Home", level: 1 });
    window.history.back();
    await waitFor(() => expect(window.location.pathname).toBe("/app/first-run"));
    await waitFor(() => expect(screen.queryByTestId("example-data")).toBeNull());
  });

  it("shows nothing of the example to someone who is not signed in", async () => {
    mockApi({ "/api/v1/me": () => ({ status: 401, body: { error: "Sign in first." } }) });
    openAt(EXAMPLE_PATH);
    const link = await screen.findByRole("link", { name: "Sign in again" });
    expect(link.getAttribute("href")).toBe("/signin/start?next=" + encodeURIComponent("/app/example"));
    expect(screen.queryByTestId("example-data")).toBeNull();
    expect(screen.queryByText(/example-co/)).toBeNull();
    expect(screen.queryByRole("button", { name: "New bucket" })).toBeNull();
  });

  it("says so when the console cannot be read, and shows nothing of the example", async () => {
    mockApi({ "/api/v1/me": () => ({ status: 500, body: { error: "The console failed." } }) });
    openAt(EXAMPLE_PATH);
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.queryByTestId("example-data")).toBeNull();
  });
});
