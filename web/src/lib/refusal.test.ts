import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import { refusalRest, refusalWords, saysMore } from "@/lib/refusal";

const no = (message: string, fields: Record<string, string> = {}) => new ApiError(422, message, fields);
const ONE = "This cannot go ahead yet: one thing needs changing first.";

describe("the reasons no field shows (a tool's settings card)", () => {
  const two = { fan: "too fast", roof: "open it first" };
  it("are said once, without the keys and without those that stand by their fields", () => {
    expect(refusalRest(no("EC2: fan: too fast; roof: open it first", two), ["open it first"])).toBe("EC2: open it first");
    expect(refusalRest(no("EC2: too fast; open it first", two), ["open it first"])).toBe("EC2: open it first");
    expect(refusalRest(no("EC2: fan: too fast; roof: open it first", two), Object.values(two))).toBe("EC2: too fast; open it first");
  });

  it("come after a tool's own sentence", () => {
    expect(refusalRest(no("EC2: Something needs a change.", two), ["open it first"])).toBe("EC2: Something needs a change. open it first");
  });
});

describe("whether a refusal says more than its reasons", () => {
  it("only when it has words, a next step or details of its own", () => {
    expect(saysMore(no("S3: Data center: pick another", { zone: "pick another" }))).toBe(false);
    expect(saysMore(no("S3: The account is full.", { zone: "pick another" }))).toBe(true);
    expect(saysMore(no("S3: The account is full."))).toBe(true);
  });
});

describe("the top line of a refusal", () => {
  it("only counts the reasons that stand by their fields, and never shows a field's inner key", () => {
    expect(refusalWords(no("EC2: subnet: it has port 22 open", { subnet: "it has port 22 open" }), true)).toBe(`EC2: ${ONE}`);
    expect(refusalWords(no("EC2: subnet: open; own_tags: no owner.", { subnet: "open", own_tags: "no owner" }), true))
      .toBe("EC2: This cannot go ahead yet: 2 things need changing first.");
    expect(refusalWords(no("EC2: it has port 22 open", { subnet: "it has port 22 open" }), true)).toBe(`EC2: ${ONE}`);
  });

  it("gives the reasons themselves, without the keys, where no field shows them", () => {
    expect(refusalWords(no("EC2: subnet: open; own_tags: no owner", { subnet: "open", own_tags: "no owner" }), false)).toBe("EC2: open; no owner");
    expect(refusalWords(no("EC2: open", { subnet: "open" }), false)).toBe("EC2: open");
  });

  it("knows a message the console cut at 500 characters", () => {
    const why = "long ".repeat(150).trim();
    expect(refusalWords(no(`EC2: ${`subnet: ${why}`.slice(0, 500)}`, { subnet: why }), true)).toBe(`EC2: ${ONE}`);
  });

  it("leaves a tool's own words alone", () => {
    for (const beside of [true, false]) {
      expect(refusalWords(no("Lamps: Something needs a change.", { room: "one word" }), beside)).toBe("Lamps: Something needs a change.");
      expect(refusalWords(no("Lamps: the lamp is on"), beside)).toBe("Lamps: the lamp is on");
      expect(refusalWords(no("Lamps: room: one word, and the lamp is on", { room: "one word" }), beside)).toBe("Lamps: room: one word, and the lamp is on");
    }
  });
});
