import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";

// Sample mode in the browser: the banner, the one made-up admin, and nothing of it outside sample mode.

afterEach(() => vi.unstubAllGlobals());

const EMPTY = { "/api/v1/plugins": { plugins: [] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };
const SAM = { ...ADMIN_ME, person: { id: "sam-rivera", name: "Sam Rivera" }, sample: true };

const menu = () => screen.getAllByRole("complementary")[0] ?? document.body;

describe("sample mode", () => {
  it("says so at the top and shows the one made-up admin, with nobody else to pick", async () => {
    mockApi({ ...EMPTY, "/api/v1/me": SAM });
    openAt("/");
    expect(await screen.findByText(/Nothing here reaches AWS/)).toBeInTheDocument();
    expect(within(menu()).getByText("Sam Rivera")).toBeInTheDocument();
    expect(within(menu()).getByText("Admin")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("one word for it: the banner, the window's title and the menu, and the banner says nothing is kept", async () => {
    mockApi({ ...EMPTY, "/api/v1/me": SAM });
    openAt("/");
    const banner = (await screen.findByText("Sample data")).closest("[role=status]");
    expect(banner).toHaveTextContent("Sample data: made-up people and made-up data. Nothing here reaches AWS. Changes you make are gone when the console restarts.");
    expect(banner).toHaveClass("sample-banner");   // the print rules keep it on paper by this name
    await waitFor(() => expect(document.title).toBe("Sample · Home · Tidewater"));
    expect(within(menu()).getByTestId("menu-sample")).toHaveTextContent("· Sample");
    expect(document.body.textContent).not.toMatch(/Sample mode|Example data/);
  });

  it("outside sample mode: no banner", async () => {
    mockApi({ ...EMPTY, "/api/v1/me": { ...ADMIN_ME, sample: false } });
    openAt("/");
    expect(await screen.findByText(/No tool is plugged in yet/)).toBeInTheDocument();
    expect(screen.queryByText(/Sample data/)).toBeNull();
    expect(screen.queryByTestId("menu-sample")).toBeNull();
    await waitFor(() => expect(document.title).toBe("Home · Tidewater"));
    expect(document.body.textContent).not.toMatch(/Sample/);
  });
});
