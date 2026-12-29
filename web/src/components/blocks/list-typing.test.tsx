import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { mockApi, openAt } from "./ops-testkit";

// How often a list's rows are drawn while a person types in its search box. Counts,
// not times: they are the same on a busy machine. Every row here draws one status pill, so a pill drawn is a row drawn.
const drawn = vi.hoisted(() => ({ pills: 0 }));
vi.mock("@/components/ui/status-pill", async (real) => {
  const all = await real<typeof import("@/components/ui/status-pill")>();
  return { ...all, StatusPill: (p: Parameters<typeof all.StatusPill>[0]) => { drawn.pills++; return all.StatusPill(p); } };
});

const ROWS = Array.from({ length: 400 }, (_, i) => ({
  key: `l${i}`, title: `lamp ${i % 2 ? "hall" : "porch"} ${i}`, status: "On", tone: "ok", open: `/v1/pages/lamps/l${i}`,
  rich: { facets: ["room"] }, facets: { room: i % 2 ? "Hall" : "Porch" },
}));
const LAMPS = { id: "lamps", name: "Lamps", version: "1", answering: true, section: { label: "Lamps" },
  tabs: [{ key: "all", label: "All", kind: "list", source: "/v1/pages/lamps" }], request_types: [], agents: [], now_checks: [] };
afterEach(() => vi.unstubAllGlobals());

it("draws no row again for a letter that keeps it, and only the new ones when the list narrows", async () => {
  mockApi({
    "/api/v1/plugins": { plugins: [LAMPS], registered: [], folder: "/plugins.d" },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [] },
    "/api/v1/plugins/lamps/pages/lamps": { contract: "v1", kind: "list", title: "Lamps", search: { placeholder: "Search lamps" },
      filters: [{ key: "room", label: "Room" }], rows: ROWS },
  });
  openAt("/p/lamps/all");
  await screen.findByText("400 rows");
  await userEvent.click(screen.getByText("Show 200 more of 200", { selector: "button" }));
  const box = screen.getByRole("searchbox", { name: "Search lamps" });
  await userEvent.click(box);
  const letter = async (k: string) => { drawn.pills = 0; await userEvent.keyboard(k); return drawn.pills; };
  // Every row holds "lamp": 400 rows stay, then the first 200 (other words start from the top of the list), and none is drawn again.
  for (const k of "lamp") expect(await letter(k)).toBe(0);
  // "lamp h" is held by every row ("porch" has an h too); "lamp ha" by the 200 of the hall, half of them not shown before.
  await userEvent.keyboard(" h");
  expect(await letter("a")).toBe(100);
  expect(await screen.findByText("200 of 400 rows")).toBeInTheDocument();
  for (const k of "ll") expect(await letter(k)).toBe(0);
  expect(screen.getByRole("list", { name: "Lamps" }).children).toHaveLength(200);
  await waitFor(() => expect(new URLSearchParams(window.location.search).get("q")).toBe("lamp hall"));
});
