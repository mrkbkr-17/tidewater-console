import { expect, it } from "vitest";
import { captionOf, fileOf } from "./list-file";
import type { PageDoc } from "./plugins";

// The words under "Download as CSV" on a list the tool cuts into pages: of the whole list, not of the ten rows on the screen.
const page = (more: object) => ({ kind: "list", title: "Changes", ...more }) as unknown as PageDoc;
const show = { key: "show", label: "Show", choices: [{ value: "all", label: "All" }, { value: "look", label: "Need a look" }] };

it("counts what the tool found, and takes its words and picks", () => {
  const paged = { source: "/v1/pages/changes", total: 73, search: { key: "search", value: "ben" }, filters: [{ ...show, picked: "look" }, { key: "person", label: "Person", all: "Everybody", picked: "Ben", choices: [] }] };
  expect(fileOf(page({ paged }), 10, 10, "", {})).toEqual({ found: 73, all: 73, q: "ben", picked: { show: ["look"], person: ["Ben"] }, now: { show: "look", person: "Ben" } });
});

it("the plain list is not narrowed; any other list is as it was", () => {
  expect(fileOf(page({ paged: { source: "/v1/pages/changes", total: 73, filters: [{ ...show, picked: "all" }] } }), 10, 10, "", {})).toEqual({ found: 73, all: 73, q: "", picked: {}, now: { show: "all" } });
  expect(fileOf(page({}), 3, 9, "x", { a: ["b"] })).toEqual({ found: 3, all: 9, q: "x", picked: { a: ["b"] } });
});

const noun = { one: "change", many: "changes" };
const file = { source: "/v1/pages/csv/changes", name: "changes", filters: { day: "day", show: "show", side: "side" },
  captions: { day: { "24": "All {rows} of the last 24 hours", "168": "All {rows} of the last 7 days" }, side: { look: "The {rows} still to look at" } } };
it.each([
  [{ found: 77, now: { day: "24" } }, "All 77 changes of the last 24 hours"],
  [{ found: 6110, picked: { day: ["168"] }, now: { day: "168" } }, "All 6,110 changes of the last 7 days"],
  [{ found: 12, picked: { day: ["2026-12-23"] }, now: { day: "2026-12-23" } }, "Only the 12 changes you filtered"],
  [{ found: 3, picked: { day: ["168"], show: ["no"] }, now: { day: "168", show: "no" } }, "Only the 3 changes you filtered"],
  [{ found: 3, q: "ben", now: { day: "24" } }, "Only the 3 changes you filtered"],
  [{ found: 1, now: { day: "24" } }, "The one here"], [{ found: 1, now: { side: "look" } }, "The 1 change still to look at"],
  [{ found: 0, now: { day: "24" } }, "Nothing to download"], [{ found: 5, now: { day: "constructor" } }, "All 5 changes"],
  [{ found: 5, picked: { person: ["Ben"] }, now: { day: "24" } }, "The whole list, not only what you filtered"],
])("the words name the days or the side that is open: %j", (at, words) => { expect(captionOf(file, noun, "The whole list", at)).toBe(words); });

it("a file may have words of its own for the plain list", () => {
  const most = { source: "/v1/pages/csv/tables", name: "tables", caption: "The 1,000 that need it most, of 6,210 tables" };
  expect(captionOf(most, noun, "The whole list", { found: 1000 })).toBe(most.caption);
  expect(captionOf(most, noun, "The whole list", { found: 4, q: "sales" })).toBe("Only the 4 changes you filtered");
});
