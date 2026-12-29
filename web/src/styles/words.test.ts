import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

// Words against what the console puts under them, for every colour set: WCAG AA, 4.5 to 1, and
// 7 to 1 where the computer asks for more contrast. The pages themselves are walked in web/e2e/tests/contrast.spec.ts and a11y-pages.spec.ts.

const light = (c: number[]) => { const [r, g, b] = c.map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a: number[], b: number[]) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const sets = (file: string) => readFileSync("src/styles/" + file, "utf-8").split(/:root[^{]*\{/).map((b) =>
  Object.fromEntries([...b.split("}")[0].matchAll(/--([\w-]+): (\d+) (\d+) (\d+);/g)].map((m) => [m[1], m.slice(2, 5).map(Number)]))).filter((t) => t.fg);

const PLAIN: [string, string[]][] = [
  ["fg", ["bg", "panel", "panel-2"]], ["muted", ["bg", "panel", "panel-2"]], ["faint", ["bg", "panel", "panel-2"]],   // faint on panel-2: a control switched off
  ["on-accent", ["accent-solid"]], ["accent", ["bg", "panel"]],
];
// Words on a fill that is not the solid one ("-deep", tailwind.config.js) are on-accent on ok, warn and crit.
const SOFT: [string, string[]][] = [["fg", ["accent-soft"]], ["accent", ["accent-soft", "panel-2"]],
  ...["ok", "warn", "crit"].map((k): [string, string[]] => ["on-accent", [k]]),
  ...["ok", "warn", "crit", "info"].map((k): [string, string[]] => [k, ["bg", "panel", "panel-2"]])];

// Colour sets: tokens.css has Light and one per other look (eight); contrast.css has the
// computer's "more contrast" light set, Color-blind safe's own, the one for a dark look, and Windows contrast on a dark palette.
test.each([["tokens.css", 4.5, [...PLAIN, ...SOFT], 9], ["contrast.css", 7, PLAIN, 4]] as const)("words in %s are at least %d to 1 on every ground", (file, need, pairs, count) => {
  const all = sets(file);
  expect(all).toHaveLength(count);
  const weak = all.flatMap((t, i) => pairs.flatMap(([ink, grounds]) => grounds.map((g) => ({ at: `set ${i + 1}: ${ink} on ${g}`, r: ratio(t[ink], t[g]) })))).filter((p) => !(p.r >= need));
  expect(weak).toEqual([]);
});

// The looks by name, each with the lowest contrast among the pairs of words and ground it is drawn with, to two places. A changed colour that moves a look's lowest pair shows here.
const DRAWN: [string, string][] = [["fg", "bg"], ["fg", "panel"], ["muted", "bg"], ["muted", "panel"], ["muted", "panel-2"], ["faint", "panel"], ["faint", "panel-2"], 
  ["accent", "panel"], ["accent", "bg"], ["accent", "accent-soft"], ["on-accent", "accent-solid"], ["ok", "panel"], ["ok", "panel-2"], 
  ["warn", "panel"], ["warn", "panel-2"], ["crit", "panel"], ["crit", "panel-2"], ["info", "panel"], ["info", "panel-2"], ["fg", "accent-soft"]];
const look = (file: string, selector: string) => {
  const css = readFileSync("src/styles/" + file, "utf-8");
  const at = css.indexOf(selector + " {");
  expect(at, selector).toBeGreaterThan(-1);
  return Object.fromEntries([...css.slice(at).split("}")[0].matchAll(/--([\w-]+): (\d+) (\d+) (\d+);/g)].map((m) => [m[1], m.slice(2, 5).map(Number)]));
};
test.each([[":root", 4.61], ["cool", 4.61], ["tide", 4.77], ["slate", 4.63], ["dark", 4.54], ["dim", 4.63], ["midnight", 4.69], ["contrast-dark", 5.07], ["color-safe", 4.8]] as const)(
  "the look %s: its lowest word contrast is %d to 1, as it was drawn", (id, lowest) => {
    const t = look("tokens.css", id === ":root" ? ":root" : `:root[data-theme="${id}"]`);
    expect(Math.round(Math.min(...DRAWN.map(([ink, ground]) => ratio(t[ink], t[ground]))) * 100) / 100).toBe(lowest);
  });

test("High contrast dark: words 7 to 1 on a card, and the same colours as a dark look when the computer asks for more contrast", () => {
  const picked = look("tokens.css", ':root[data-theme="contrast-dark"]');
  for (const ink of ["fg", "muted", "faint"]) expect(ratio(picked[ink], picked.panel), ink).toBeGreaterThanOrEqual(7);
  const asked = look("contrast.css", ':root:root:root:is([data-theme="slate"], [data-theme="dark"], [data-theme="dim"], [data-theme="midnight"], [data-theme="contrast-dark"])');
  expect(Object.keys(asked).length).toBeGreaterThan(20);
  // But for its blue, a shade lighter there: 7 to 1, where the picked look is at least 4.5.
  for (const [name, value] of Object.entries(asked)) if (!/^accent(-solid)?$/.test(name)) expect(picked[name], name).toEqual(value);
});

test("every look in the picker has its colours, and every dark look is named wherever dark is told apart", async () => {
  const { THEMES } = await import("@/lib/theme");
  const read = (path: string) => readFileSync(path, "utf-8");
  const tokens = read("src/styles/tokens.css");
  for (const t of THEMES) {
    if (t.value !== "light") expect(tokens, t.value).toContain(`:root[data-theme="${t.value}"] {`);
    const scheme = t.value === "light" ? "light" : tokens.split(`:root[data-theme="${t.value}"] {`)[1].split("}")[0].match(/color-scheme: (\w+);/)?.[1];
    expect(scheme, t.value).toBe(t.dark ? "dark" : "light");
  }
  const dark = ":is(" + THEMES.filter((t) => t.dark).map((t) => `[data-theme="${t.value}"]`).join(", ") + ")";
  expect(tokens).toContain(":root" + dark + " .brand-dark { display: block; }");
  expect(read("src/styles/contrast.css")).toContain(":root:root:root" + dark + " {");
  expect(read("tailwind.config.js")).toContain(dark);
  const start = read("index.html");
  expect(start).toContain("html" + dark + " { color-scheme: dark; }");
  expect(start).toContain('" ' + THEMES.map((t) => t.value).join(" ") + ' "');
  expect(tokens + start).not.toMatch(/prefers-color-scheme|tablet|tide-dark/);
});

// The solid colours: bars, dots and fills 3 to 1 on a card. Color-blind safe's yellow also has an outline in the darker
// one and stripes (styles/states.css). The edge of a text field is 3 to 1 on a card in every look.
test("solid colours and the edge of a field stand out on a card in every look", () => {
  const weak = sets("tokens.css").flatMap((t, i) => ["accent-solid", "ok-solid", "warn-solid", "crit-solid", "field"].filter((k) => ratio(t[k], t.panel) < 3).map((k) => `${i + 1}: ${k}`));
  expect(weak).toEqual([]);
  const css = readFileSync("src/styles/states.css", "utf-8");
  expect(css).toMatch(/\[data-theme="color-safe"\][^{]*\.bg-warn[^{]*\{[^}]*clip-path: polygon/);
  expect(css).toContain("repeating-linear-gradient(135deg, rgb(var(--warn-solid)) 0 4px");
});
