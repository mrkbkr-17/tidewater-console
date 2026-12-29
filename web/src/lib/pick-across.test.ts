import { expect, it } from "vitest";
import { canTakeAll, countOf, isOn, MOST, NOTHING, takeAll, tick, toPick } from "./pick-across";

const row = (id: string) => ({ id, text: `${id} us-east-1` });

it("names ticked one by one stay when the search changes, and are sent as names", () => {
  let a = tick(NOTHING, [row("crm-logs"), row("crm-photos")], "crm", true);
  a = tick(a, [row("web-logs")], "web", true);
  expect(isOn(a, "crm-logs", "crm-logs", "web")).toBe(true);
  a = tick(a, [row("crm-photos")], "", false);
  expect(toPick(a)).toEqual({ ids: ["crm-logs", "web-logs"] });
});

it("all that match is sent as the search and what was left out", () => {
  let a = takeAll(" crm ", 21);
  expect(countOf(a)).toBe(21);
  a = tick(a, [row("crm-logs")], "crm", false);
  expect(toPick(a)).toEqual({ all: { q: "crm" }, except: ["crm-logs"] });
  expect(countOf(a)).toBe(20);
  expect(countOf(tick(a, [row("crm-logs")], "crm", true))).toBe(21);
});

it("under other words, a row nobody can tell about is neither, and can't be ticked", () => {
  const a = takeAll("crm", 21);
  expect(isOn(a, "crm-logs", "crm-logs us-east-1", "logs")).toBe(true);
  expect(isOn(a, "web-logs", "web-logs us-east-1", "logs")).toBeUndefined();
  expect(tick(a, [row("web-logs")], "logs", false)).toBe(a);
  expect(isOn(takeAll("", 280), "web-logs", "web-logs", "logs")).toBe(true);
});

it("all that match is offered only when it loses nothing that is ticked", () => {
  const crm = tick(NOTHING, [row("crm-logs")], "", true);
  expect(canTakeAll(crm, "crm", 21)).toBe(true);
  expect(canTakeAll(crm, "web", 9)).toBe(false);
  expect(canTakeAll(crm, "", 280)).toBe(true);
  // Matched by a tag the page doesn't see: it was ticked under those words.
  expect(canTakeAll(tick(NOTHING, [row("old-files")], "crm", true), "crm", 21)).toBe(true);
  expect(canTakeAll(takeAll("crm", 21), "crm", 21)).toBe(false);
});

it("never holds more names than one request may", () => {
  expect(countOf(tick(NOTHING, Array.from({ length: MOST + 5 }, (_, i) => row(`b${i}`)), "", true))).toBe(MOST);
});
