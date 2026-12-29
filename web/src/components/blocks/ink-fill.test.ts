import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { inkFill } from "@/components/blocks/board-d";

// The walks over every page are web/e2e/tests/contrast.spec.ts.

test("a pale shade gets a line round it in the full colour; a full colour gets none", () => {
  for (const [ink, token] of [["accent-2", "--cat-1"], ["accent-3", "--cat-1"], ["ghost", "--cat-1"], ["teal-2", "--teal"]])
    expect(inkFill(ink).boxShadow).toBe(`inset 0 0 0 1px rgb(var(${token}))`);
  expect(inkFill("c8")).toEqual({ background: "rgb(var(--cat-8))" });
  for (const odd of ["constructor", "__proto__", "toString"]) expect(inkFill(odd)).toEqual({ background: "rgb(var(--cat-1))" });
  expect(inkFill(undefined, "broken")).toEqual({ background: "rgb(var(--crit-solid))" });
});

const light = (c: number[]) => { const [r, g, b] = c.map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a: number[], b: number[]) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test.each([["tokens.css", 3, 2.7, 9], ["contrast.css", 4.5, 4.5, 4]])("every chart colour in %s is at least %d to 1 on a card and %d on a bar's track (the designer's values, as given)", (file, need, track, blocks) => {
  const sets = readFileSync("src/styles/" + file, "utf-8").split(/:root[^{]*\{/).map((b) =>
    Object.fromEntries([...b.split("}")[0].matchAll(/--([\w-]+): (\d+) (\d+) (\d+);/g)].map((m) => [m[1], m.slice(2, 5).map(Number)]))).filter((t) => t["cat-1"]);
  expect(sets).toHaveLength(blocks);
  for (const t of sets) for (let i = 1; i <= 8; i++) for (const under of ["panel", "panel-2"])
    expect(ratio(t["cat-" + i], t[under]), `cat-${i} on ${under}`).toBeGreaterThanOrEqual(under === "panel" ? need : track);
});
