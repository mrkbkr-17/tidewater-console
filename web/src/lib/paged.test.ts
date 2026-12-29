import { describe, expect, it } from "vitest";
import { askedAt, asksMore, askWith, inAddress, pickedIn } from "@/lib/paged";

describe("what a list in pages is asked", () => {
  it("goes into the console's address and back, beside what is there", () => {
    const at = "/v1/pages/changes?person=Tom+Lind&day=168&page=2";
    const mine = inAddress(at, new URLSearchParams("look=big&p.kind=ec2&open=x"));
    expect(mine.toString()).toBe("look=big&p.person=Tom+Lind&p.day=168&p.page=2");
    expect(askedAt("/v1/pages/changes", mine)).toBe(at);
  });
  it("is the tab's own address, letter for letter, when nothing is asked", () => {
    expect(askedAt("/v1/pages/a%20b?x=1", new URLSearchParams("q=1&open=y&p.="))).toBe("/v1/pages/a%20b?x=1");
  });
  it("starts from the first page with other words, and an empty pick goes", () => {
    expect(askWith("/v1/pages/c?day=24&page=3&until=now&kind=s3", { kind: "", search: "a\tb" })).toBe("/v1/pages/c?day=24&search=a+b");
  });
  it("shows the tool's usual pick until another is asked, and turning a page is nothing to clear", () => {
    const f = { key: "day", label: "Day", picked: "24", choices: [] };
    expect(pickedIn("/v1/pages/c", f)).toBe("24");
    expect(pickedIn("/v1/pages/c?day=168", f)).toBe("168");
    expect([asksMore("/v1/pages/c?page=2&until=x"), asksMore("/v1/pages/c?day=24")]).toEqual([false, true]);
  });
});
