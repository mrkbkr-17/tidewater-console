import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import type { PluginList } from "@/lib/plugins";

// Ctrl K and list search over rows with odd characters, with made-up
// plug-ins: accents typed or not, other scripts, emoji, signs that mean something to a pattern, markup, and keys that
// need escaping in an address. No match and many matches are in search-coverage.test.tsx.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });
beforeEach(() => localStorage.clear());

const tab = (key: string, label: string, kind = "list", find = true) => ({ key, label, kind, source: "/v1/pages/" + key, ...(find ? { find: true } : {}) });
const LIST: PluginList = {
  plugins: [
    { id: "ecluses", name: "Écluses du port", version: "1", answering: true, section: { label: "Écluses" }, request_types: [],
      tabs: [tab("portes", "Portes")] },
    { id: "bays", name: "Bays", version: "1", answering: true, request_types: [],
      tabs: [tab("a", "Alpha"), tab("b", "Bravo"), tab("c", "Charlie")] },
  ] as never,
  registered: [],
};

const ODD_KEY = "café/1?x=1&y=#2 %";
const row = (key: string, title: string, more: Record<string, unknown> = {}) => ({ key, title, status: "Open", tone: "ok", ...more });
const PORTES = { kind: "list", title: "Portes", search: true, rows: [
  row(ODD_KEY, "Café du Port", { open: "/v1/pages/portes/c1" }),
  row("nfd", "Cafe\u{301} Noir"),
  row("tr", "İzmir İskele"),
  row("de", "Straße am Hafen"),
  row("jp", "港の灯台", { line: "灯台 north" }),
  row("gr", "ΛΙΜΆΝΙ Πειραιά"),
  row("fish", "Fish market 🐟", { status: "Open ❤️" }),
  row("signs", "gate (a+b) [x] *.* $5 ^up \\back"),
  row("plain", "plain-row", { status: "Shut" }),
  row("html", "<img src=x onerror=alert(1)> gate"),
  row("amp", "Fish & chips #1 50%"),
  row("soft", "Lock\u{ad}keeper"),
  row("full", "ＷＥＳＴ ＧＡＴＥ"),
  row("old", "Vieille écluse"),
  ...Array.from({ length: 9 }, (_, i) => row("e" + i, `Écluse n°${i + 1}`)),
] };
// Many matches: three lists of 500 bays each.
const bays = (p: string) => ({ kind: "list", title: p, rows: Array.from({ length: 500 }, (_, i) => row(p + i, `bay ${p}-${i}`)) });
const ANSWERS = {
  "/api/v1/plugins": LIST,
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
  "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
  "/api/v1/plugins/ecluses/pages/portes/c1": { kind: "detail", title: "Café du Port", status: "Open", tone: "ok", facts: [] },
  "/api/v1/plugins/ecluses/pages/portes": PORTES,
  "/api/v1/plugins/bays/pages/a": bays("Alpha"), "/api/v1/plugins/bays/pages/b": bays("Bravo"), "/api/v1/plugins/bays/pages/c": bays("Charlie"),
};

const BOX = "Search tasks, settings, pages and names";
const titles = () => screen.queryAllByRole("option").map((o) => o.querySelector("span > span")?.textContent);
const main = () => screen.getByRole("navigation", { name: "Main" });

async function ctrlK(path = "/") {
  mockApi(ANSWERS);
  openAt(path);
  await within(main()).findByRole("link", { name: "Écluses" });
  await userEvent.keyboard("{Control>}k{/Control}");
  return screen.findByRole("combobox", { name: BOX });
}
/** Pasted, so signs like { and [ reach the box as they are. */
async function put(box: HTMLElement, text: string) {
  await userEvent.clear(box);
  await userEvent.click(box);
  if (text) await userEvent.paste(text);
}
async function finds(box: HTMLElement, text: string, want: string[]) {
  await put(box, text);
  await waitFor(() => expect(titles()).toEqual(want));
}

describe("accents, other scripts and look-alike letters", () => {
  it("an accent typed or not finds the same rows, composed or not, in any case", async () => {
    const box = await ctrlK();
    await finds(box, "cafe", ["Café du Port", "Cafe\u{301} Noir"]);
    await finds(box, "café", ["Café du Port", "Cafe\u{301} Noir"]);
    await finds(box, "CAFE\u{301}", ["Café du Port", "Cafe\u{301} Noir"]);
    await finds(box, "noir fermé", []);
  });

  it("Turkish dotted I, German sharp s, Greek, Japanese, full-width letters and a soft hyphen", async () => {
    const box = await ctrlK();
    await finds(box, "izmir iskele", ["İzmir İskele"]);
    await finds(box, "strasse", ["Straße am Hafen"]);
    await finds(box, "STRAẞE", ["Straße am Hafen"]);
    await finds(box, "λιμάνι", ["ΛΙΜΆΝΙ Πειραιά"]);
    await finds(box, "λιμανι πειραια", ["ΛΙΜΆΝΙ Πειραιά"]);
    await finds(box, "灯台", ["港の灯台"]);
    await finds(box, "west gate", ["ＷＥＳＴ ＧＡＴＥ"]);
    await finds(box, "ｗｅｓｔ", ["ＷＥＳＴ ＧＡＴＥ"]);
    await finds(box, "lockkeeper", ["Lock\u{ad}keeper"]);
  });

  it("an invisible space pasted with the words still finds the row", async () => {
    const box = await ctrlK();
    await finds(box, "mar\u{200b}ket", ["Fish market 🐟"]);
    await finds(box, "\u{feff}market\u{a0}fish", ["Fish market 🐟"]);
  });

  it("a page or menu entry is found with or without its accents", async () => {
    const box = await ctrlK();
    await put(box, "ecluses portes");
    await waitFor(() => expect(screen.getAllByRole("option")[0]).toHaveTextContent(/^PortesÉcluses$/));
  });
});

describe("signs, emoji and markup are plain letters", () => {
  it("signs that mean something to a pattern find only the row that holds them", async () => {
    const box = await ctrlK();
    for (const s of ["(a+b)", "[x]", "*.*", "$5", "^up", "\\back", "(a+b) [x]"]) await finds(box, s, ["gate (a+b) [x] *.* $5 ^up \\back"]);
    await finds(box, "50%", ["Fish & chips #1 50%"]);
    await finds(box, "& #1", ["Fish & chips #1 50%"]);
  });

  it("the bar between a row's fields is not a word a row holds: | finds nothing, and words do not join across fields", async () => {
    const box = await ctrlK();
    await put(box, "|");
    expect(await screen.findByText("Nothing found for “|”.")).toBeInTheDocument();
    // "plain-row" then its status "Shut": the end of one field and the start of the next are not one word.
    await finds(box, "row shut", ["plain-row"]);
    await finds(box, "rowshut", []);
    await finds(box, "row | shut", []);
  });

  it("emoji are found with or without their colour sign", async () => {
    const box = await ctrlK();
    await finds(box, "🐟", ["Fish market 🐟"]);
    await finds(box, "❤️", ["Fish market 🐟"]);
    await finds(box, "❤", ["Fish market 🐟"]);
  });

  it("markup in a row's name is drawn as letters, never as markup", async () => {
    const box = await ctrlK();
    await finds(box, "<img", ["<img src=x onerror=alert(1)> gate"]);
    expect(screen.getByRole("listbox", { name: "Results" }).querySelector("img")).toBeNull();
  });
});

describe("keys and words that need escaping in the address", () => {
  it("a row whose key holds / ? & # % and an accent opens its own card", async () => {
    const box = await ctrlK();
    await finds(box, "port", ["Portes", "Café du Port"]);
    await userEvent.click(screen.getByRole("option", { name: /Café du Port/ }));
    expect(window.location.pathname).toBe("/app/p/ecluses/portes");
    expect(new URLSearchParams(window.location.search).get("open")).toBe(ODD_KEY);
    expect(await screen.findByRole("dialog", { name: "Café du Port" })).toBeInTheDocument();
  });

  it("a row with no card opens the list searched for its name, & # and % kept", async () => {
    const box = await ctrlK();
    await finds(box, "chips", ["Fish & chips #1 50%"]);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(new URLSearchParams(window.location.search).get("q")).toBe("Fish & chips #1 50%"));
    expect(within(await screen.findByRole("list", { name: "Portes" })).getAllByRole("listitem").map((li) => li.textContent?.slice(0, 19)))
      .toEqual(["Fish & chips #1 50%"]);
  });

  it("names that start with the words come first, accent or not, five of them", async () => {
    const box = await ctrlK();
    await put(box, "ecluse");
    // The Écluses entry's own page, then the rows. Vieille écluse does not start with the word, so it is not in the five.
    await waitFor(() => expect(titles()).toEqual(["Portes", ...Array.from({ length: 5 }, (_, i) => `Écluse n°${i + 1}`)]));
    expect(screen.getByRole("group", { name: "Portes, 5 of 10" })).toBeInTheDocument();
  });
});

describe("many matches over many lists", () => {
  it("one word over three lists of 500: five rows in all, and how many there are", async () => {
    const box = await ctrlK();
    await put(box, "bay");
    // The three lists' pages match too (their entry is Bays).
    await waitFor(() => expect(titles().filter((t) => t?.startsWith("bay "))).toHaveLength(5));
    expect(screen.getByRole("group", { name: /, 5 of 1500$/ })).toBeInTheDocument();
  });
});

describe("the list page's own search box", () => {
  it("finds the same rows as Ctrl K: accents, signs and | as letters", async () => {
    mockApi(ANSWERS);
    openAt("/p/ecluses/portes?q=CAFE");
    const list = await screen.findByRole("list", { name: "Portes" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    const search = screen.getByRole("searchbox");
    await userEvent.clear(search);
    await userEvent.click(search);
    await userEvent.paste("[x]");
    await waitFor(() => expect(screen.getByText("1 of 23 rows")).toBeInTheDocument());
    await userEvent.clear(search);
    await userEvent.paste("|");
    expect(await screen.findByText(/No rows match “\|”/)).toBeInTheDocument();
  });
});
