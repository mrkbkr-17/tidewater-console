import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi } from "./ops-testkit";
import { cleanFields, FormView } from "./plugin-kit";
import type { FieldDef, PageDoc } from "@/lib/plugins";

// The "?" beside a field (contract section 4, "A calmer form", `help_card`). Made-up fields; no tool is asked.
const CARD = { title: "Find the zone ID", lines: ["Each zone has an ID, like <b>z4</b>."], steps: ["Run `zones --list`.", "Copy the ID. <script>window.bad = 1</script>"],
  see: "An ID like `z4`.", different: "Ask the person who runs it.", good_to_know: "The ID never changes.", source: "From the made-up guide." };
const zone = (help_card: unknown = CARD, more = {}) => ({ key: "zone", label: "Zone", kind: "text", required: true, missing: "Enter the zone's ID, such as z4.", help_card, ...more }) as unknown as FieldDef;
const doc = (fields: FieldDef[], look: string | undefined = "calm"): PageDoc => ({ kind: "form", title: "New thing", look, fields, submit: { label: "Continue", plan: {} } }) as PageDoc;
const ask = () => screen.getByRole("button", { name: "Help: find the zone ID" });

describe("the ? beside a field", () => {
  it("opens a card with everything sent, in order; markup stays words and backticks are code", async () => {
    render(<FormView doc={doc([zone()])} onSubmit={() => {}} />);
    expect(screen.getByLabelText("Zone Required").tagName).toBe("INPUT");   // the "?" is no part of the label
    await userEvent.click(ask());
    const card = within(await screen.findByRole("dialog", { name: "Find the zone ID" }));
    expect(card.getByText("Each zone has an ID, like <b>z4</b>.")).toBeInTheDocument();
    expect(card.getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Run zones --list.", "Copy the ID. <script>window.bad = 1</script>"]);
    expect(card.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["What you should see", "If it looks different", "Good to know"]);
    expect(card.getByText("zones --list").tagName).toBe("CODE");
    expect(card.getByText("z4").tagName).toBe("CODE");
    expect(card.getByText("From the made-up guide.")).toBeInTheDocument();
    expect(document.querySelector("[role=dialog] b, [role=dialog] script")).toBeNull();
    expect(card.queryByRole("button", { name: /AI/ })).toBeNull();
  });

  it("opens and closes with the keyboard, which comes back to it; nothing is checked or sent by reading", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc([zone()])} onSubmit={sent} />);
    for (const shut of ["{Escape}", "Close"]) {
      ask().focus();
      await userEvent.keyboard("{Enter}");
      const card = await screen.findByRole("dialog");
      await waitFor(() => expect(card.contains(document.activeElement)).toBe(true));
      if (shut === "Close") await userEvent.click(within(card).getAllByRole("button", { name: "Close" }).at(-1)!);
      else await userEvent.keyboard(shut);
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() => expect(ask()).toHaveFocus());
    }
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Enter the zone's ID, such as z4.")).toBeNull();
    expect(sent).not.toHaveBeenCalled();
    // Leaving the field itself still checks it.
    await userEvent.click(screen.getByLabelText(/^Zone/));
    await userEvent.click(document.body);
    expect(await screen.findByText("Enter the zone's ID, such as z4.")).toBeInTheDocument();
  });

  it("stands beside buttons and a tick box too, and only on a calm form", () => {
    const pick = zone(CARD, { kind: "choice", choices: ["a", "b"] }), tick = zone({ ...CARD, title: "Why tick" }, { key: "t", kind: "check" });
    const { unmount } = render(<FormView doc={doc([pick, tick])} onSubmit={() => {}} />);
    expect(ask()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Help: why tick" })).toBeInTheDocument();
    unmount();
    render(<FormView doc={doc([pick, tick], "plain")} onSubmit={() => {}} />);
    expect(screen.queryByRole("button", { name: /^Help/ })).toBeNull();
  });

  it("draws only the parts that were sent; an odd shape is left out and a long list is counted", () => {
    const card = (c: unknown) => cleanFields([zone(c)], true)[0].help_card;
    for (const odd of ["words", 7, [], {}, { title: "Only a title" }, { title: " ", lines: ["x"] }, { title: "T", steps: "x", see: 4 }]) expect(card(odd)).toBeUndefined();
    expect(card({ title: "T", lines: [1, "x", null], see: { a: 1 } })).toMatchObject({ title: "T", lines: ["x"], see: undefined });
    const steps = card({ title: "T", steps: Array.from({ length: 60 }, (_, n) => `step ${n}`) })!.steps!;
    expect([steps.length, steps.at(-1)]).toEqual([51, "and 10 more lines"]);
  });
});

// The tool's own page of steps in the card's place (`open`, `open_with`).
describe("the ? that opens a page of steps on AWS", () => {
  afterEach(() => vi.unstubAllGlobals());
  const region = { key: "region", label: "Region", kind: "choice", choices: ["us-east-1", "eu-west-1"], default: "us-east-1" } as unknown as FieldDef;
  const PAGE = { kind: "detail", title: "Find the zone ID", facts: [], aws_steps: { version: 1, account: "managed", steps: [{ title: "Find the panel “Service health”" }] } };
  const draw = (answers: Parameters<typeof mockApi>[0]) => {
    const calls = mockApi({ "/api/v1/setup/aws-accounts": { v: 1, managed: "444455556666", tools: {}, sign_in: null }, ...answers });
    render(<QueryClientProvider client={new QueryClient()}><FormView plugin="buckets" doc={doc([region, zone({ ...CARD, open: "/v1/pages/zone-id", open_with: "region" })])} onSubmit={() => {}} /></QueryClientProvider>);
    return calls;
  };

  it("asks for the region picked on the form, and draws the steps with the account", async () => {
    const calls = draw({ "/api/v1/plugins/buckets/pages/zone-id?region=eu-west-1": PAGE });
    await userEvent.click(screen.getByRole("radio", { name: "eu-west-1" }));
    await userEvent.click(ask());
    const card = within(await screen.findByRole("dialog", { name: "Find the zone ID" }));
    expect(await card.findByTestId("aws-steps")).toHaveTextContent("Use this AWS account4444 5555 6666");
    expect(card.getByText("Find the panel “Service health”")).toBeInTheDocument();
    expect(card.queryByText("From the made-up guide.")).toBeNull();
    expect(calls.some((c) => c.url.endsWith("/pages/zone-id?region=eu-west-1"))).toBe(true);
  });

  it("a page that is not there: the card as it was; an address that is no page of the tool's is not kept", async () => {
    draw({ "/api/v1/plugins/buckets/pages/zone-id?region=us-east-1": () => ({ status: 404, body: { error: "No such page." } }) });
    await userEvent.click(ask());
    expect(await within(await screen.findByRole("dialog")).findByText("From the made-up guide.")).toBeInTheDocument();
    expect(cleanFields([zone({ ...CARD, open: "https://example.com/" })], true)[0].help_card).not.toHaveProperty("open");
  });

  it("a heading over a question with cards is drawn when it is sent", () => {
    const pick = { key: "again", label: "Pause", kind: "choice", drawn: "cards", choices: [{ value: "a", label: "After 2 hours" }], heading: "Pause it again" } as unknown as FieldDef;
    render(<FormView doc={doc([pick])} onSubmit={() => {}} />);
    expect(screen.getByRole("heading", { name: "Pause it again" })).toBeInTheDocument();
  });
});
