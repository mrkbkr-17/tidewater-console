import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { keepPlace, placeNow } from "@/pages/sign-in/state";
import { dropCopy, KEPT } from "./kept";
import { leftAt } from "./order/later";
import { toolsStandIn } from "./tools/stand-in";

// Where the person is in the setup, on the server: another browser carries on there. Offline, made-up.

const LINK = "https://example.awsapps.com/start", AT = "/first-run?step=ec2/turn-on#paste";
/** The server's part; it lives longer than a browser. */
function server(kept: Record<string, unknown> | null) {
  const box = { kept };
  const calls = mockApi({ "/api/v1/me": ADMIN_ME, "/api/v1/setup/steps": { phase: "done", steps: [], waiting: [], pending: 0 }, [KEPT]: () => ({ body: { v: 1, kept: box.kept } }),
    ["PATCH " + KEPT]: (_u: string, b: unknown) => { box.kept = Object.fromEntries(Object.entries({ ...box.kept, ...(b as object) }).filter(([, v]) => v !== null)); return { body: { v: 1, kept: box.kept } }; } });
  return { box, calls };
}
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); sessionStorage.setItem("tw_first_run_shown", "1"); });
afterEach(() => { cleanup(); dropCopy(); vi.unstubAllGlobals(); });

it("carries on in a browser that has nothing, and sends what changes there", async () => {
  const { box } = server({ left: AT, fits: "have", link: LINK });
  openAt("/");
  await waitFor(() => expect(placeNow()).toMatchObject({ fits: "have", link: LINK }));
  expect(leftAt("ec2", "turn-on")).toBe(AT);
  keepPlace({ page: "test" });
  keepPlace({ link: undefined });
  await waitFor(() => expect(box.kept).toEqual({ left: AT, fits: "have", page: "test" }));
  expect(localStorage.getItem("tw_sign_in_place")).toBeNull();
});

it("Finish setup on Home opens the page that was left, in a browser that never saw it", async () => {
  const at = "/first-run?step=buckets/aws-connect#paste", each = { s3: { level: "basic", region: "us-east-1", account: null, on: false } };
  mockApi({ ...toolsStandIn({ picked: ["buckets"], installed: ["buckets"] }).answers, "/api/v1/me": ADMIN_ME, [KEPT]: { v: 1, kept: { left: at } },
    "/api/v1/signin-choice": { choice: "password", aws_ready: false, on: false, from_settings: false, problem: "", next: "", first_setup: false },
    "/api/v1/setup/choices": { v: 1, mark: "1", admin: "admin", tools: ["s3"], signin: "admin", each, confirmed: "2026-12-26T20:00:00Z", begun: true },
    "/api/v1/setup/tool-install": { here: true, running: false, tools: [{ id: "s3", state: "installed" }] } });
  openAt("/");
  // Home's row, and the header's button.
  await waitFor(() => expect(screen.getAllByRole("link", { name: "Finish setup" }).map((l) => l.getAttribute("href"))).toEqual(["/app" + at, "/app" + at]));
});

it("takes over what an older console kept in the browser, once", async () => {
  localStorage.setItem("tw_sign_in_place", JSON.stringify({ fits: "have", page: "add", step: 3, link: LINK }));
  localStorage.setItem("tw_setup_left", AT);
  localStorage.setItem("tw_budget_asked", "s3");
  const { box } = server(null);
  openAt("/");
  await waitFor(() => expect(box.kept).toEqual({ left: AT, fits: "have", page: "add", link: LINK, budget: "s3" }));
  await waitFor(() => expect(["tw_sign_in_place", "tw_setup_left", "tw_budget_asked"].map((k) => localStorage.getItem(k))).toEqual([null, null, null]));
});

it("does not let an older browser's place win over the server's", async () => {
  localStorage.setItem("tw_sign_in_place", JSON.stringify({ fits: "have", page: "file" }));
  const { box } = server({ fits: "have" });
  openAt("/");
  await waitFor(() => expect(localStorage.getItem("tw_sign_in_place")).toBeNull());
  expect(placeNow().fits).toBe("have");
  expect(box.kept).toEqual({ fits: "have" });
  expect(screen.queryByText("When their file arrives, carry on here.")).toBeNull();
});
