import { act, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OneWindow } from "@/pages/setup/back/BackPage";
import { W } from "@/pages/setup/back/words";
import { open, pace, questions, useWaits } from "./one-window";

// The window that waits for AWS (lib/one-window.ts), with a made-up server.

let sent: Record<string, unknown>[] = [], says: unknown = {};
const reply = () => Promise.resolve(new Response(JSON.stringify(says), { status: 200 }));
beforeEach(() => {
  questions.on = true;
  sent = []; says = {};
  sessionStorage.clear();
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn((_: string, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body ?? "{}"))); return reply(); }));
});
afterEach(() => { questions.on = false; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

it("asks every two seconds, then less and less often", () => {
  expect([0, 4, 6, 29, 31, 119, 121].map((minutes) => pace(minutes * 60_000))).toEqual([2000, 2000, 5000, 5000, 15_000, 15_000, 60_000]);
});

it("asks nothing while the page does not wait, stops when it is left, and goes on where the server says", async () => {
  const to = vi.spyOn(open, "to").mockImplementation(() => {});
  const page = renderHook(({ on }) => useWaits("budget", on), { initialProps: { on: false } });
  await pass(5000);
  expect(sent).toEqual([]);
  page.rerender({ on: true });
  await pass(4100);
  expect(sent.length).toBe(3);
  expect(sent[0]).toMatchObject({ at: "budget", every: 2, last: false });
  page.rerender({ on: false });
  await pass(10_000);
  expect(sent.length).toBe(6);   // three seconds more, in case the page moved on just before the server knew
  expect(sent.map((s) => s.last)).toEqual([false, false, false, false, false, true]);
  expect(sent[5].id).toBe(sent[0].id);
  says = { goes_on: "x", to: "/app/setup/budget/confirm" };
  page.rerender({ on: true });
  await pass(5000);
  expect(to).toHaveBeenCalledTimes(1);
  expect(to).toHaveBeenCalledWith("/app/setup/budget/confirm");
  expect(sent.length).toBe(7);
});

it("another window went on: the short page, and what was typed stays behind it", async () => {
  const Page = () => { useWaits("budget", true); return <input aria-label="Typed" defaultValue="" />; };
  render(<OneWindow><Page /></OneWindow>);
  const box = screen.getByLabelText("Typed") as HTMLInputElement;
  box.value = "kept";
  says = { over: "x" };
  await pass(2100);
  expect(screen.getByRole("heading", { name: W.title })).toBeVisible();
  expect(box).not.toBeVisible();
  expect(box.value).toBe("kept");
});

it.each([["s3", "S3 Buckets", "Amazon S3: done on AWS"], ["ledger", "Ledger", "Ledger: done on AWS"]])("the short page names the tool: %s", async (id, name, title) => {
  const Page = () => { useWaits(id, true); return null; };
  render(<OneWindow><Page /></OneWindow>);
  says = { over: id, taken: true, soon: false, signed_in: true, tool: { id, name } };
  await pass(2100);
  expect(screen.getByRole("heading", { name: title })).toBeVisible();
  expect(document.title).toBe(title);
});

it.each([[true, W.unfinished], [undefined, W.lead]])("the short page says where to go on; the link could not be used: %s", async (unfinished, words) => {
  const Page = () => { useWaits("s3", true); return null; };
  render(<OneWindow><Page /></OneWindow>);
  says = { over: "x", taken: true, soon: false, signed_in: true, tool: { id: "s3", name: "S3 Buckets" }, unfinished };
  await pass(2100);
  expect(screen.getByText(words)).toBeVisible();
});

it("a link that did not finish the connection: a page with something typed stays and waits on, one without goes on; a finished one always does", async () => {
  const to = vi.spyOn(open, "to").mockImplementation(() => {});
  let typed = true;
  vi.stubGlobal("fetch", vi.fn((_: string, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body ?? "{}"))); const r = reply(); says = {}; return r; }));   // once, as the server says it
  const stay = vi.fn((_mark: string) => typed);
  renderHook(() => useWaits("s3", true, stay));
  await pass(100);
  says = { goes_on: "x", to: "/app/first-run?step=s3/aws-connect#paste-old" };
  await pass(2000);
  expect(stay.mock.calls).toEqual([["#paste-old"]]);
  expect(to).not.toHaveBeenCalled();
  await pass(2100);
  const asked = sent.filter((s) => s.at === "s3");   // not what watchTaken asks
  expect(asked.at(-1)!.id).not.toBe(asked[0].id);   // the next return from AWS finds it waiting
  says = { goes_on: "y", to: "/app/first-run#confirm" };
  await pass(2000);
  expect(stay).toHaveBeenCalledTimes(1);
  expect(to.mock.calls).toEqual([["/app/first-run#confirm"]]);
  typed = false;
  says = { goes_on: "z", to: "/app/first-run#paste-old" };
  renderHook(() => useWaits("ec2", true, stay));
  await pass(100);
  expect(to).toHaveBeenLastCalledWith("/app/first-run#paste-old");
});

it("stayed with what was typed, then Go on here instead was pressed in the other window: this one says so", async () => {
  vi.spyOn(open, "to").mockImplementation(() => {});
  const Page = () => { useWaits("s3", true, () => true); return null; };
  render(<OneWindow><Page /></OneWindow>);
  says = { goes_on: "x", to: "/app/first-run#paste-old" };
  await pass(2100);
  says = { over: "x" };
  await pass(5100);
  expect(screen.getByRole("heading", { name: W.title })).toBeVisible();
});
