import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mockApi } from "@/components/blocks/ops-testkit";
import { addUploads, answerUpload, forgetUploads, stopAllUploads, useUploads } from "@/lib/uploads";
import { renderHook, waitFor } from "@testing-library/react";

// Uploads without their page: what the page's own tests cannot time, with a made-up tool and bucket.

const F = "/api/v1/plugins/canal/files/upload";
const CALLS = { on: true, label: "Upload", start: "/v1/files/upload/start", part: "/v1/files/upload/part", finish: "/v1/files/upload/finish", stop: "/v1/files/upload/stop",
  part_bytes: 4, max_bytes: 100, sum_header: "X-Tidewater-Sha256" } as unknown as Parameters<typeof addUploads>[1]["calls"];
const add = (...names: string[]) => addUploads(names.map((n) => new File(["abc"], n)), { plugin: "canal", bucket: "canal-logs", prefix: "", calls: CALLS, done: () => {} });
const started = (key: string) => ({ body: { status: "started", upload: `u-${key}`, key, part_bytes: 4, parts: 1, replace: false } });

beforeEach(() => forgetUploads());
afterEach(() => { forgetUploads(); vi.unstubAllGlobals(); });

it("Sign out of AWS: an upload that waits to be finished is not sent while the one before it is cleared", async () => {
  // Every finish says the name is there, so each file waits with its piece at S3; clearing the pieces takes a moment.
  const calls = mockApi({ [`POST ${F}/start`]: (_: string, b: { key: string }) => started(b.key), [`PUT ${F}/part`]: { status: "sent" },
    [`POST ${F}/finish`]: (_: string, b: { replace: boolean }) => ({ body: b.replace ? { status: "done" } : { status: "exists", message: "There already.", choices: [{ key: "replace", label: "Replace" }] } }),
    [`POST ${F}/stop`]: { status: "stopped" } });
  const plain = fetch, held = { start: [] as (() => void)[], stop: [] as (() => void)[] };
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    const last = url.endsWith("/start") && String(init?.body).includes("d.txt"), clears = url.endsWith("/stop");
    return last || clears ? new Promise((go) => held[last ? "start" : "stop"].push(() => go(plain(url, init)))) : plain(url, init);
  }));
  const { result } = renderHook(() => useUploads());
  add("a.txt", "b.txt");
  await waitFor(() => expect(result.current.map((u) => u.state)).toEqual(["asking", "asking"]));
  add("d.txt");
  await waitFor(() => expect(result.current[2].state).toBe("sending"));
  result.current.slice(0, 2).forEach((u) => answerUpload(u.id, "replace"));   // both wait behind d.txt, with a piece at S3 each
  const over = stopAllUploads("canal");
  let ended = false;
  void over.then(() => { ended = true; });
  held.start.forEach((go) => go());   // d.txt ends, while S3 is still being asked to clear a.txt
  await waitFor(() => expect(held.stop.length).toBeGreaterThan(1));
  held.stop.splice(1, 1)[0]();
  await new Promise((go) => setTimeout(go, 50));   // the time in which the next file in line would be sent
  await waitFor(() => { held.stop.splice(0).forEach((go) => go()); expect(ended).toBe(true); });
  await new Promise((go) => setTimeout(go, 50));
  expect(result.current.map((u) => u.state)).toEqual(["stopped", "stopped", "stopped"]);
  expect(calls.filter((c) => c.url.endsWith("/finish") && (c.body as { replace?: boolean }).replace)).toHaveLength(0);
});

it("a tool that always says the upload is gone is not asked for ever", async () => {
  const calls = mockApi({ [`POST ${F}/start`]: (_: string, b: { key: string }) => started(b.key), [`POST ${F}/stop`]: { status: "stopped" },
    [`PUT ${F}/part`]: () => ({ status: 409, body: { error: "S3 no longer has this upload.", why: "upload-gone" } }) });
  const { result } = renderHook(() => useUploads());
  add("a.txt");
  await waitFor(() => expect(result.current[0].state).toBe("failed"));
  expect(calls.filter((c) => c.url.endsWith("/start")).length).toBeLessThan(6);
});
