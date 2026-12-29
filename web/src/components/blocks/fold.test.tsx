import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { DetailView } from "@/components/blocks/plugin-kit";
import { cleanPage } from "@/lib/page-shape";
import type { PageDoc } from "@/lib/plugins";

// Folded rows (contract `fold: true`), with a made-up tool's card.
const RAW = { contract: "v1", kind: "detail", title: "How to reach the north lock", line: "Just want to look? Choose Open the board's page.",
  links: [{ key: "w", label: "Open the board's page", url: "https://eu-west-2.console.aws.amazon.com/s3/buckets/north", new_window: true }],
  facts: [{ label: "Region", value: "eu-west-2" },
    { label: "Address", value: "https://north.example.com/report.csv", copy: true, fold: true, details: "For apps that sign in.", group: "For apps and scripts" },
    { label: "Who can open it", value: "The keepers and the water board.", fold: true, details: "Who reaches it.", group: "For apps and scripts" }] };
const view = (lead?: boolean) => render(<DetailView doc={cleanPage(RAW) as PageDoc} run={() => {}} plugin="canals" lead={lead} />);
const row = (name: RegExp) => screen.getByRole("button", { name });

describe("A folded row", () => {
  it("is closed when the card opens: its name and what it is for, no text and no Copy button", () => {
    view(true);
    for (const name of [/^Address/, /^Who can open it/]) expect(row(name)).toHaveAttribute("aria-expanded", "false");
    expect(row(/^Address/)).toHaveAccessibleName("Address For apps that sign in.");
    expect(screen.queryByText("https://north.example.com/report.csv")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Copy/ })).toBeNull();
    // Rows that do not fold stay in view.
    expect(screen.getByText("eu-west-2")).toBeVisible();
  });

  it("opens by keyboard with its text and Copy button inside, and closes again; the others stay closed", async () => {
    view(true);
    const u = userEvent.setup();
    row(/^Address/).focus();
    await u.keyboard("{Enter}");
    expect(row(/^Address/)).toHaveAttribute("aria-expanded", "true");
    const opened = document.getElementById(row(/^Address/).getAttribute("aria-controls")!)!;
    expect(within(opened).getByText("https://north.example.com/report.csv")).toBeInTheDocument();
    expect(within(opened).getByRole("button", { name: "Copy Address" })).toBeInTheDocument();
    expect(row(/^Who can open it/)).toHaveAttribute("aria-expanded", "false");
    await u.keyboard(" ");
    expect(row(/^Address/)).toHaveAttribute("aria-expanded", "false");
    expect(opened).not.toBeVisible();
    await u.click(row(/^Who can open it/));
    expect(screen.getByText("The keepers and the water board.")).toBeVisible();
  });

  it("an opened copy box wraps long lines instead of scrolling sideways", async () => {
    view(true);
    await userEvent.click(row(/^Address/));
    expect(screen.getByText("https://north.example.com/report.csv")).toHaveClass("whitespace-pre-wrap");
  });
});

describe("A pop-up card's own line", () => {
  it("comes first, above its buttons; a full page draws it under its title instead", () => {
    const { container, unmount } = view(true);
    const lead = screen.getByText(/^Just want to look\?/);
    const button = screen.getByRole("link", { name: /Open the board's page/ });
    expect(lead.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.textContent?.indexOf("Just want")).toBeLessThan(container.textContent!.indexOf("Open the board"));
    unmount();
    view(false);
    expect(screen.queryByText(/^Just want to look\?/)).toBeNull();
  });
});
