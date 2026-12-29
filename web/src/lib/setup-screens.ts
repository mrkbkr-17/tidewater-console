import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { eachIn, obj, textIn, textsIn, type Obj as Raw } from "@/lib/shape";
import { getJson, postJson } from "@/lib/api";
import { awsConsoleUrl, settingsPath } from "@/lib/plugins";
import { stepsPath } from "@/lib/step-screen";

// A tool's own setup screens (tidewater_console/plugins/setup_screens.py): its settings as cards, and the last question of its setup, which
// one to look after. All words come from the tool. An older tool sends neither, and its settings page is then as it was.

/** A call the tool names with a button. It is only compared with the few this console knows: the server, never the tool, says which address is asked. */
export interface Call { method: string; path: string; body?: Record<string, unknown> }
/** One choice of a card, with what happens and what does not. */
export interface CardChoice {
  value: string; label: string; line: string; now: boolean; will: string[]; wont: string[]; undo: string; details: string; button: string; done: string; after: string;
  call: Call | null; then: string;
}
/** A card with choices. */
export interface ToolCard { title: string; intro: string; picked: string; choices: CardChoice[]; goes: string }
/** One of: a call of the tool, one of its pages, a card with choices, another screen of the console, or a page of AWS. */
export interface ScreenButton { key: string; label: string; primary: boolean; call: Call | null; opens: string; goes: string; card: ToolCard | null; url: string }
/** One line of a card on the settings page. */
export interface ScreenRow { key: string; label: string; line: string; tone: string; endsIn: string; why: string; button: ScreenButton | null }
/** One card of the settings page. */
export interface ScreenPart { key: string; title: string; line: string; rows: ScreenRow[]; buttons: ScreenButton[] }
/** A tool's settings page as cards. */
export interface Screen {
  title: string; state: string; pill: { label: string; tone: string } | null; example: boolean; cards: ScreenPart[];
  note: { tone: string; title: string; line: string; buttons: ScreenButton[] } | null;
}
/** One thing that can be picked. */
export interface PickRow { value: string; name: string; status: string; tone: string; line: string }
/** The page that asks which one to look after, with one page of its list. */
export interface PickDoc {
  state: "list" | "empty" | "wrong" | "reading"; title: string; line: string; heading: string; why: string; details: string; poll: boolean; example: boolean;
  region: { label: string; value: string; choices: string[] }; account: { line: string; label: string; card: ToolCard | null };
  notes: string[]; buttons: ScreenButton[]; search: string | null; states: { value: string; label: string }[]; rows: PickRow[]; picked: { value: string; name: string } | null;
  nothing: { heading: string; line: string } | null; pager: { from: number; to: number; previous: boolean; next: boolean; previousLabel: string; nextLabel: string; page: number };
  matching: number; use: string; note: string; /** What to do on AWS first, as a page of the tool's with `aws_steps`. */ open: string;
}
/** What the tool says once one is picked. */
export interface Picked { title: string; message: string; after: string; left: string; note: string; picked: boolean }

const text = (v: unknown) => textIn(v, { trim: false });
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const texts = (v: unknown) => textsIn(v, { trim: false });
/** A page of AWS's own console, and nothing else, is ever a link here. */
const awsUrl = (v: unknown) => awsConsoleUrl(v, { signIn: false }) ?? "";

const call = (v: unknown): Call | null => {
  const r = obj(v);
  return text(r.path).startsWith("/v1/") ? { method: text(r.method) || "GET", path: text(r.path), body: obj(r.body) } : null;
};
/** A card with choices; null when there is nothing to choose. */
export function cleanCard(v: unknown): ToolCard | null {
  const r = obj(v);
  const choices = eachIn<CardChoice>(r.choices, (c) => (text(c.label) ? { value: text(c.value) || text(c.label), label: text(c.label), line: text(c.line), now: c.now === true,
    will: texts(c.will), wont: texts(c.wont), undo: text(c.undo), details: text(c.details), button: text(c.button), done: text(c.done), after: text(c.after),
    call: call(c.call), then: text(c.then) } : null));
  return text(r.title) && choices.length ? { title: text(r.title), intro: text(r.intro), picked: text(r.picked), choices, goes: text(r.goes) } : null;
}
const button = (r: Raw): ScreenButton | null => {
  const b = { key: text(r.key) || text(r.label), label: text(r.label), primary: r.primary === true, call: call(r.call), opens: text(r.opens), goes: text(r.goes), card: cleanCard(r.card), url: awsUrl(r.url) };
  return b.label && (b.call || b.opens || b.goes || b.card || b.url) ? b : null;
};
const row = (r: Raw): ScreenRow | null => (text(r.label) ? { key: text(r.key) || text(r.label), label: text(r.label), line: text(r.line), tone: text(r.tone), endsIn: text(r.ends_in),
  why: text(r.why), button: button(obj(r.button)) } : null);

/** The tool's settings as cards; null when it sends none that can be drawn. */
export function cleanScreen(v: unknown): Screen | null {
  const r = obj(v), n = obj(r.note), p = obj(r.pill);
  const cards = eachIn<ScreenPart>(r.cards, (c) => (text(c.title) ? { key: text(c.key), title: text(c.title), line: text(c.line), rows: eachIn(c.rows, row), buttons: eachIn(c.buttons, button) } : null));
  if (!text(r.title) || !cards.length) return null;
  return { title: text(r.title), state: text(r.state), pill: text(p.label) ? { label: text(p.label), tone: text(p.tone) } : null, example: r.example === true, cards,
    note: text(n.title) || text(n.line) ? { tone: text(n.tone), title: text(n.title), line: text(n.line), buttons: eachIn(n.buttons, button) } : null };
}
/** The page to pick from. An answer in no state this console knows is an error, so the page says so and not "none". */
export function cleanPick(v: unknown): PickDoc {
  const r = obj(v), g = obj(r.region), a = obj(r.account), o = obj(a.other), p = obj(r.picked), pg = obj(r.pager), use = obj(r.use), none = obj(r.nothing), s = obj(r.search);
  const state = text(r.state) as PickDoc["state"];
  if (!["list", "empty", "wrong", "reading"].includes(state)) throw new Error("The tool’s answer could not be read.");
  return { state, title: text(r.title), line: text(r.line), heading: text(r.heading), why: text(r.why), details: text(r.details), poll: r.poll === true, example: r.example === true,
    region: { label: text(g.label) || "Region", value: text(g.value), choices: texts(g.choices) }, account: { line: text(a.line), label: text(o.label), card: cleanCard(o.card) },
    notes: texts(r.notes), buttons: eachIn(r.buttons, button), search: text(s.placeholder) || null, states: eachIn(r.states, (x) => (text(x.value) ? { value: text(x.value), label: text(x.label) } : null)),
    rows: eachIn<PickRow>(r.rows, (x) => (text(x.value) && text(x.name) ? { value: text(x.value), name: text(x.name), status: text(x.status), tone: text(x.tone), line: text(x.line) } : null)),
    picked: text(p.value) ? { value: text(p.value), name: text(p.name) } : null, nothing: text(none.heading) ? { heading: text(none.heading), line: text(none.line) } : null,
    pager: { page: num(pg.page) || 1, from: num(pg.from), to: num(pg.to), previous: pg.previous === true, next: pg.next === true, previousLabel: text(pg.previous_label) || "Previous", nextLabel: text(pg.next_label) || "Next" },
    matching: num(r.matching), use: text(use.label) || "Use {name}", note: text(use.note), open: text(r.open) };
}

const api = (tool: string) => `/api/v1/plugins/${encodeURIComponent(tool)}/setup`;
/** The address of the page to pick from. */
export const pickPath = (tool: string) => `${settingsPath(tool)}/pick`;
/** The other screens a tool's button may go to, by the word the tool sends. A word that is not here has no screen in this console yet, and its
 *  button is not drawn. A new screen adds its line here. */
export const SCREENS: Record<string, (tool: string) => string> = {
  "which-warehouse": pickPath,
  "everyones-queries": (tool) => stepsPath(tool),
};
/** Words this page answers itself, with the calls there are today. */
export const HERE = ["setup", "change-level", "turn-off"];
/** Whether a button with this word leads anywhere here. */
export const leads = (goes: string) => HERE.includes(goes) || Object.hasOwn(SCREENS, goes);

const screenKey = (tool: string) => ["plugins", tool, "setup-screen"];
/** Reads the tool's cards again after a change. */
export const readAgain = (qc: QueryClient, tool: string) => qc.invalidateQueries({ queryKey: screenKey(tool) });
const ask = async (tool: string, check: boolean) => cleanScreen(obj(await getJson<unknown>(`${api(tool)}/screen${check ? "?check=1" : ""}`)).screen);

/** The tool's settings as cards. null: it sends none (an older tool, or one that does not answer): the page is then as it was.
 *  check: once it is drawn, AWS is asked behind the page whether it still accepts this computer. */
export function useToolScreen(tool: string, enabled: boolean, check = false) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: screenKey(tool), enabled: enabled && !!tool, retry: false, queryFn: () => ask(tool, false).catch(() => null) });
  const asked = useRef("");
  const there = !!q.data;
  useEffect(() => {
    if (!check || !there || asked.current === tool) return;
    asked.current = tool;
    void checkAgain(qc, tool).catch(() => undefined);   // not known: the screen shows what this computer keeps
  }, [check, there, tool, qc]);
  return q;
}
/** Ask AWS once, through the tool. The tool keeps what AWS said, so a read after this one says it too. */
export async function checkAgain(qc: QueryClient, tool: string): Promise<void> {
  const count = () => qc.getQueryState(screenKey(tool))?.dataUpdateCount;
  const before = count();
  const now = await ask(tool, true);
  if (!now) return;
  if (count() !== before) return void readAgain(qc, tool);   // something was changed meanwhile: its answer is the newer one
  await qc.cancelQueries({ queryKey: screenKey(tool) });
  qc.setQueryData(screenKey(tool), now);
}
/** What is still to pick, in the tool's own words: setup's last question. Nothing when it has taken one by itself. */
export const leftToPick = (s?: Screen | null) =>
  s?.cards.flatMap((c) => c.rows).find((r) => r.tone === "attention" && r.button?.goes === "which-warehouse" && r.key !== "region");

/** Turns "Only this account" on or off, and gives back what the tool says. */
export async function setOnly(tool: string, on: boolean): Promise<string> {
  return text(obj(await postJson<unknown>(`${api(tool)}/only-account`, { on })).message);
}

/** What is asked of the list. */
export interface Asked { region: string; search: string; state: string; page: number }
const readPick = async (tool: string, a: Asked, fresh: boolean) => {
  const p = new URLSearchParams();
  if (a.region) p.set("region", a.region);
  if (a.search) p.set("search", a.search);
  if (a.state && a.state !== "all") p.set("state", a.state);
  if (a.page > 1) p.set("page", String(a.page));
  if (fresh) p.set("fresh", "1");
  const q = p.toString();
  return cleanPick(await getJson<unknown>(`${api(tool)}/warehouse${q ? `?${q}` : ""}`));
};
/** One page of the list. While the tool still reads it, it is asked again; the page before stays until the next is there. */
export function usePick(tool: string, a: Asked, enabled: boolean) {
  const qc = useQueryClient();
  const queryKey = ["setup-pick", tool, a.region, a.search, a.state, a.page];
  const q = useQuery({ queryKey, enabled, retry: false, staleTime: 0, gcTime: 60_000, queryFn: () => readPick(tool, a, false),
    placeholderData: (before: PickDoc | undefined) => (before?.state === "list" && before.region.value === (a.region || before.region.value) ? before : undefined),
    refetchInterval: (s) => (s.state.data?.poll ? 2_000 : false) });
  return { ...q, fresh: async () => { const now = await readPick(tool, a, true); await qc.cancelQueries({ queryKey }); qc.setQueryData(queryKey, now); } };
}
/** Tells the tool which one to look after; null: none for now. */
export async function sendPick(tool: string, region: string, value: string | null): Promise<Picked> {
  const r = obj(await postJson<unknown>(`${api(tool)}/warehouse`, { region, warehouse: value }));
  return { title: text(r.title), message: text(r.message), after: text(r.after), left: text(r.left), note: text(r.note), picked: !!r.warehouse };
}
