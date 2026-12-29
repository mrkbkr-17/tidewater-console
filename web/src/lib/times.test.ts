import { describe, expect, it } from "vitest";
import { choiceWords, timesLink, weekOf } from "./times";
import type { PageDoc } from "./plugins";

const FIVE = ["mon", "tue", "wed", "thu", "fri"];

describe("the week of on and off times", () => {
  it("is on between the two times on the days picked", () => {
    expect(weekOf(FIVE, "08:00", "18:00")).toEqual([...FIVE.map(() => [[8, 18]]), [], []]);
    expect(weekOf(["sun"], "09:30", "17:00")).toEqual([[], [], [], [], [], [], [[9.5, 17]]]);
  });
  it("past midnight goes off on the days picked only, as the tool's own answer says", () => {
    expect(weekOf(["mon", "tue"], "22:00", "06:00")).toEqual([[[0, 6], [22, 24]], [[0, 6], [22, 24]], [[0, 24]], [[0, 24]], [[0, 24]], [[0, 24]], [[0, 24]]]);
  });
  it.each([[[], "08:00", "18:00"], [FIVE, "none", "18:00"], [FIVE, "08:00", "08:00"], [FIVE, "8", "18:00"], ["mon", "08:00", "18:00"]])(
    "has no picture for %j, %s, %s", (d, on, off) => expect(weekOf(d, on, off)).toBeNull());
});

it("reads a choice's words", () => {
  expect(choiceWords("Off every night: on from 08:00 to 18:00 (suggested)")).toEqual({ title: "Off every night", line: "On from 08:00 to 18:00.", suggested: true });
  expect(choiceWords("Never")).toEqual({ title: "Never", suggested: false });
});

it("takes only a list's link `times` to a page of times", () => {
  const doc = (link: object, kind = "list") => ({ kind, title: "Schedules", links: [link] }) as unknown as PageDoc;
  expect(timesLink(doc({ key: "times", label: "Set", open: "/v1/pages/times" }))?.label).toBe("Set");
  expect(timesLink(doc({ key: "times", label: "Set", open: "/v1/pages/other" }))).toBeUndefined();
  expect(timesLink(doc({ key: "times", label: "Set", url: "https://example.com/times" }))).toBeUndefined();
  expect(timesLink(doc({ key: "times", label: "Set", open: "/v1/pages/times" }, "summary"))).toBeUndefined();
});
