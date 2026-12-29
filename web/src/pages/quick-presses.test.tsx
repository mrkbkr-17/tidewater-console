import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";

// Two quick presses on Settings > Updates send once.
// The guard is useOnce (lib/once.ts),
// which had tests on the forms but none here. A made-up tool and made-up sets; every answer here is made up.

afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

/** Two presses before the page has drawn anything in between. */
const twice = (b: HTMLElement) => act(async () => { b.click(); b.click(); });
const sent = (calls: Call[], end: string) => calls.filter((c) => c.method !== "GET" && c.url.endsWith(end));
const SHELL = { "/api/v1/plugins": { plugins: [], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };

describe("Settings > Updates", () => {
  const VIEW = { check: "daily", channel: "stable", sample: false, running: { set: "2026.12.2", channel: "stable" }, console: "0.1.0",
    problem: null, checked_at: Math.floor(Date.now() / 1000) - 7200, reached: true, why: "", command: "",
    offer: { set: "2026.12.3", channel: "stable", security: false, needs_first: null, parts: [{ part: "tidewater-s3", from: "0.7.0", to: "0.7.1", notes: "Made up." }] } };

  async function page(extra: Record<string, Answer> = {}) {
    const calls = mockApi({ ...SHELL, "/api/v1/updates": VIEW, ...extra });
    openAt("/settings/updates");
    await screen.findByRole("heading", { name: "Tidewater 2026.12.3 is available" });
    return calls;
  }

  it("Check now pressed twice looks once, and can be pressed again afterwards", async () => {
    const calls = await page({ "POST /api/v1/updates/check": { ...VIEW, offer: null } });
    const button = screen.getByRole("button", { name: "Check now" });
    await twice(button);
    await screen.findByText("Nothing newer on Stable.");
    await waitFor(() => expect(screen.getByRole("button", { name: "Check now" })).toBeEnabled());
    expect(sent(calls, "/check")).toHaveLength(1);
    await twice(screen.getByRole("button", { name: "Check now" }));
    await waitFor(() => expect(sent(calls, "/check")).toHaveLength(2));
    await waitFor(() => expect(screen.getByRole("button", { name: "Check now" })).toBeEnabled());
    expect(sent(calls, "/check")).toHaveLength(2);
  });

  it("a choice pressed twice is saved once, and so are two choices pressed together: the first one counts", async () => {
    let now: Record<string, unknown> = VIEW;
    const calls = await page({ "PUT /api/v1/settings/updates": (_u: string, b: unknown) => ({ body: (now = { ...now, ...(b as object) }) }) });
    const radio = (name: RegExp) => screen.getByRole("radio", { name });
    await twice(radio(/^Edge/));
    await waitFor(() => expect(radio(/^Edge/)).toBeChecked());
    await waitFor(() => expect(radio(/^Edge/)).toBeEnabled());
    expect(sent(calls, "/settings/updates").map((c) => c.body)).toEqual([{ channel: "edge" }]);

    await act(async () => { radio(/^Stable/).click(); radio(/^Off/).click(); });
    await waitFor(() => expect(radio(/^Stable/)).toBeChecked());
    await waitFor(() => expect(radio(/^Stable/)).toBeEnabled());
    expect(radio(/^Once a day/)).toBeChecked();
    expect(sent(calls, "/settings/updates").map((c) => c.body)).toEqual([{ channel: "edge" }, { channel: "stable" }]);
  });
});
