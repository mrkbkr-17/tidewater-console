import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";

// The pages outside the frame with the menu (sign-in, first setup, budget), when a page's code file does not come: the browser's own
// failure, after pageCode has given up. They left a blank window.
vi.mock("@/lib/page-code", async (real) => ({ ...(await real<typeof import("@/lib/page-code")>()),
  pageCode: () => Promise.reject(new TypeError("Failed to fetch dynamically imported module: http://localhost/app/assets/Page-old.js")) }));

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear(); window.history.pushState({}, "", "/app/"); });

it.each(["/sign-in/choose", "/sign-in/start", "/first-run", "/setup/budget", "/settings/tags"])("%s says it could not be loaded, with Reload", async (page) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  sessionStorage.setItem("tw_first_run_shown", "1");
  mockApi({ "/api/v1/plugins": { plugins: [], registered: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/setup/steps": { phase: "done", steps: [], pending: 0 } });
  const { container } = openAt(page);
  await waitFor(() => expect(console.error).toHaveBeenCalled());
  expect(container).not.toBeEmptyDOMElement();
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("This page could not be loaded");
  expect(within(alert).getByRole("button", { name: "Reload" })).toBeInTheDocument();
  expect(within(screen.getByRole("main")).getByRole("alert")).toBe(alert);
});
