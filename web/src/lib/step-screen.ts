import { eachIn, obj, sentIn as text, type Obj } from "@/lib/shape";
import { getJson, postJson } from "@/lib/api";
import { awsConsoleUrl, settingsPath, toneIn } from "@/lib/plugins";

// A tool's screen of steps a person does outside the console, with a line to copy and a check at the end (docs/console-plugins.md section 5;
// GET and POST /v1/setup/queries). All words are the tool's. What it sends is read part by part; a button this console cannot follow is left out.

export type Tone = "ok" | "warn" | "crit" | "muted";
/** A card with a text to copy and send. */
export interface SendCard { title: string; intro: string; text: string; copy: string; close: string }
/** One of: copy a text, a page of AWS, a card to send, the check, a change (its plan first), a page of the tool, or a screen of the console. */
export interface StepButton { label: string; primary: boolean; copy: string; url: string; card: SendCard | null; check: string; plan: Obj | null; opens: string; goes: string }
/** One step, with the text to copy. */
export interface Step { key: string; title: string; line: string; text: string; buttons: StepButton[] }
/** The whole screen. */
export interface StepScreen {
  state: string; title: string; pill: { text: string; tone: Tone } | null; line: string; which: string; note: { title: string; line: string; tone: Tone } | null;
  steps: Step[]; buttons: StepButton[]; more: { value: string; name: string; line: string } | null;
  /** The same steps as a page of the tool's with `aws_steps`. */ open: string;
}

const PATH = "/v1/setup/queries";

const button = (r: Obj): StepButton | null => {
  const c = obj(r.card), call = obj(r.call), inCard = eachIn(c.buttons, (b) => (text(b.label) ? { label: text(b.label, 60), copy: text(b.copy, 4000) } : null), 4);
  const b: StepButton = {
    label: text(r.label, 80), primary: r.primary === true, copy: text(r.copy, 4000), url: awsConsoleUrl(r.url) ?? "",
    card: text(c.title) && text(c.text) ? { title: text(c.title, 200), intro: text(c.intro), text: text(c.text, 4000), copy: inCard.find((x) => x.copy)?.label || "Copy",
      close: inCard.find((x) => !x.copy)?.label || "Close" } : null,
    // Only the screen's own check is ever sent from here.
    check: call.method === "POST" && call.path === PATH ? text(obj(call.body).warehouse, 300) : "",
    plan: Object.keys(obj(r.plan)).length ? obj(r.plan) : null, opens: text(r.opens, 300), goes: text(r.goes, 60),
  };
  return b.label && (b.copy || b.url || b.card || b.check || b.plan || b.opens || b.goes) ? b : null;
};

/** The screen out of the tool's answer; what this console cannot follow is left out. */
export function cleanStepScreen(raw: unknown): StepScreen {
  const r = obj(raw), p = obj(r.pill), n = obj(r.note), m = obj(r.more);
  return {
    state: text(r.state, 40), title: text(r.title, 200), pill: text(p.label) ? { text: text(p.label, 80), tone: toneIn(p.tone) } : null, line: text(r.line),
    which: text(obj(r.warehouse).value, 300), note: text(n.title) ? { title: text(n.title), line: text(n.line), tone: toneIn(n.tone) } : null,
    steps: eachIn(r.steps, (s) => (text(s.title) ? { key: text(s.key, 60) || text(s.title), title: text(s.title, 200), line: text(s.line), text: text(s.text, 4000), buttons: eachIn(s.buttons, button, 6) } : null), 12),
    buttons: eachIn(r.buttons, button, 6), more: text(m.value) && text(m.name) ? { value: text(m.value, 300), name: text(m.name, 200), line: text(m.line) } : null,
    open: text(r.open, 300),
  };
}

/** The page of these steps in the console. */
export const stepsPath = (tool: string) => `${settingsPath(tool)}/queries`;
/** The key the screen is kept under. */
export const stepsKey = (tool: string, which: string, example: string) => ["plugins", tool, "step-screen", which, example];
const address = (tool: string, ask: Record<string, string>) => {
  const q = new URLSearchParams(Object.entries(ask).filter(([, v]) => v)).toString();
  return `/api/v1/plugins/${encodeURIComponent(tool)}/setup/queries${q ? `?${q}` : ""}`;
};
/** Reads the screen. */
export const readSteps = (tool: string, warehouse: string, example: string) => getJson<unknown>(address(tool, { warehouse, example })).then(cleanStepScreen);
/** Asks the tool to look whether the steps are done. */
export const checkSteps = (tool: string, warehouse: string, example: string) => postJson<unknown>(address(tool, { example }), { warehouse }).then(cleanStepScreen);
