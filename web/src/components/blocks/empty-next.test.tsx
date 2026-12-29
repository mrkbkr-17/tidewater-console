import { screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { EMPTY_POLL } from "@/lib/running";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const TOOL = { plugins: [{ id: "buckets", name: "S3", version: "1.0.0", answering: true, section: { label: "S3" }, tabs: [{ key: "buckets", label: "Buckets", source: "/v1/pages/buckets" }], request_types: [] }] };
const list = (more: object) => ({ contract: "v1", kind: "list", title: "Buckets", rows: [], ...more });
const NONE = "Tidewater doesn't manage any buckets yet";

it("an empty list says what to do with a link to the tool's settings, and goes away by itself once there is a row", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let now = list({ empty: NONE, empty_next: { text: "Make one with New bucket, or choose buckets you already have in Settings > Amazon S3.", link: "Settings > Amazon S3" } });
  mockApi({ "/api/v1/plugins": TOOL, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] },
    "/api/v1/plugins/buckets/pages/buckets": () => ({ body: now }) });
  openAt("/p/buckets/buckets");
  expect(await screen.findByText(NONE)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Settings > Amazon S3" })).toHaveAttribute("href", "/app/settings/tools/buckets");
  expect(screen.getByTestId("no-data")).toHaveTextContent("Make one with New bucket, or choose buckets you already have in Settings > Amazon S3.");
  now = list({ rows: [{ key: "photos", title: "photos", status: "In sync", tone: "ok" }] });
  await vi.advanceTimersByTimeAsync(EMPTY_POLL + 100);
  await waitFor(() => expect(screen.queryByText(NONE)).toBeNull());
  expect(screen.getAllByText("photos").length).toBeGreaterThan(0);
});
