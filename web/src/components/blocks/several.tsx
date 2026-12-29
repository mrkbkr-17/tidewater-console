import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FoldedFact } from "@/components/blocks/folded-fact";
import { nouns } from "@/components/blocks/list-search";
import { Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { FoldedText } from "@/components/ui/folded";
import { Progress } from "@/components/ui/progress";
import { Said } from "@/components/ui/said";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { ApiError, postJson } from "@/lib/api";
import { askPlan } from "@/lib/ask-plan";
import { dollars } from "@/lib/format";
import { unsure } from "@/lib/lost";
import { useOnce } from "@/lib/once";
import { getPage } from "@/lib/page-shape";
import { pageApi, type Action, type PageDoc, type PageRow } from "@/lib/plugins";
import { refusalWords } from "@/lib/refusal";
import { fromRows, howItWent, readPlan, undoOf, type Left, type SeveralAction, type SeveralPlan, type Went } from "@/lib/several";
import { sendTabEvent } from "@/lib/tabs";
import { forTicked, ownForm, severalForms, type FormButton } from "@/lib/several-form";
import { cn } from "@/lib/utils";
import { useToast } from "@/shell/toast";

// Several rows of a list with one plan (contract section 4, "Several at once"; first user Tidewater EC2). A list page that sends `several` gets a tick on each row, and a bar with its
// buttons once something is picked. One button makes one plan; nothing changes before its confirm.

/** How often the list is read while a change is under way, and for how long at most. */
export const LOOK_MS = 4_000;
const LOOK_FOR_MS = 15 * 60_000;
/** What is left out, before "Show all". */
const LEFT_SHOWN = 10;
/** From this many rows on there is a button that picks all that fit the search. */
const MANY_ROWS = 10;

/** The rows ticked on a list, by their key. */
export interface Ticks { on: Set<string>; toggle: (r: PageRow) => void }

/** The tick of one row, for its name's place. A row the tool gave none keeps the room, so the names stay in line. */
export function Tick({ r, ticks, className }: { r: PageRow; ticks: Ticks; className?: string }) {
  if (!r.pick) return <span className={cn("w-[18px] shrink-0", className)} aria-hidden />;
  return <input type="checkbox" checked={ticks.on.has(r.key)} disabled={!r.pick.name} onChange={() => ticks.toggle(r)} aria-label={`Pick ${r.title}`}
    title={r.pick.name ? undefined : r.pick.not} className={cn("touch-44 size-[18px] shrink-0 accent-accent-solid disabled:opacity-40", className)} />;
}

/** Why a row can't be picked, under its name. */
export const PickNot = ({ r, ticks }: { r: PageRow; ticks?: Ticks }) =>
  (ticks && r.pick && !r.pick.name && r.pick.not ? <div className="text-caption text-muted">{r.pick.not}</div> : null);

type Card = { act: SeveralAction; undo?: boolean } & (
  | { at: "asking" }
  | { at: "failed"; title: string; words: string; tone: "warn" | "crit"; details?: string; next?: string }
  | { at: "none"; left: Left[] }
  | { at: "plan"; plan: SeveralPlan }
  | { at: "run"; plan: SeveralPlan; so?: number }
  | { at: "said"; words: string }
  | { at: "done"; plan: SeveralPlan; went: Went[]; words?: string; back: SeveralPlan | null });

/** `found`: the rows that fit the search, `shown`: those of them drawn, `run`: how a button of the page is pressed. */
export function useSeveral(plugin: string, source: string | undefined, doc: PageDoc, rows: PageRow[], { found, shown, run }: {
  found: PageRow[]; shown: PageRow[]; run: (a: Action, from?: { source: string; row?: string }) => void;
}): {
  ticks?: Ticks; /** Above the rows. */ over: ReactNode; bar: ReactNode; card: ReactNode; quiet: Set<string>;
} {
  // The buttons that go straight to a plan, and those that ask in a form first (lib/several-form.ts).
  const plans = (doc.kind === "list" && doc.several?.actions || []).flatMap((a) => (a.plan ? [{ ...a, plan: a.plan }] : [])), forms = severalForms(doc);
  const several = plans.length || forms.length ? { by: doc.several?.by, most: doc.several?.most ?? doc.several_form?.most, actions: plans } : undefined;
  const [on, setOn] = useState<Set<string>>(() => new Set());
  const [card, setCard] = useState<Card | null>(null);
  const turn = useRef(0);
  const qc = useQueryClient(), toast = useToast(), once = useOnce();
  // The page left: a change under way is not asked after any more.
  useEffect(() => () => { turn.current++; }, []);
  const ticks = useMemo<Ticks | undefined>(() => several && {
    on, toggle: (r) => setOn((was) => { const now = new Set(was); if (!now.delete(r.key)) now.add(r.key); return now; }),
  }, [!!several, on]); // eslint-disable-line react-hooks/exhaustive-deps
  const picked = useMemo(() => (several && on.size ? rows.filter((r) => on.has(r.key) && r.pick?.name) : []), [!!several, on, rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const running = card?.at === "run" ? card.plan : null;
  // The card says how these went, so each does not say it in a toast as well.
  const quiet = useMemo(() => {
    const ids = new Set(running?.things.map((t) => t.id));
    return new Set(ids.size ? rows.filter((r) => r.pick?.id && ids.has(r.pick.id)).map((r) => r.key) : []);
  }, [running, rows]);
  if (!several) return { over: null, bar: null, card: null, quiet };

  const noun = nouns(doc), many = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? noun.one : noun.many}`;
  const api = `/api/v1/plugins/${encodeURIComponent(plugin)}/apply`;
  const readAgain = () => qc.invalidateQueries({ queryKey: ["plugins"], predicate: (q) => q.queryKey[1] !== "needs" });
  const changed = () => { void readAgain(); sendTabEvent({ kind: "changed", plugin }); };
  const failed = (e: unknown, title: string): Omit<Extract<Card, { at: "failed" }>, "act"> => ({
    at: "failed", title, words: e instanceof ApiError ? refusalWords(e, false) : e instanceof Error ? e.message : "Something went wrong.",
    tone: e instanceof ApiError && e.status >= 400 && e.status < 500 ? "warn" : "crit",
    details: e instanceof ApiError ? e.details : undefined, next: e instanceof ApiError ? e.next : undefined });

  const groups = new Map<string, number>();
  if (several.by) for (const r of picked) { const g = String(r.facets?.[several.by] ?? "none"); groups.set(g, (groups.get(g) || 0) + 1); }
  const by = several.by ? (doc.filters?.find((f) => f.key === several.by)?.label || several.by).toLowerCase() : "";
  const over = !!several.most && picked.length > several.most;
  const stop = groups.size > 1 ? `One plan covers one ${by}. You picked ${[...groups].map(([g, n]) => `${n} in ${g}`).join(" and ")}.`
    : over ? (plans.length ? `One plan takes at most ${many(several.most!)}.` : `At most ${several.most!.toLocaleString("en-US")} at once.`) : "";

  const plan = (act: SeveralAction) => once(async () => {
    const mine = ++turn.current, here = () => turn.current === mine;
    setCard({ act, at: "asking" });
    const at = several.by && groups.size === 1 ? { [several.by]: [...groups.keys()][0] } : {};
    try {
      const answer = await askPlan(plugin, { ...act.plan, ...at, several: { names: picked.map((r) => r.pick!.name) } }, here);
      if (!here()) return;
      const p = readPlan(answer);
      if (answer.status === "planned" && p.things.length) setCard({ act, at: "plan", plan: p });
      else if (p.left.length || answer.status === "nothing to do") setCard({ act, at: "none", left: p.left });
      else setCard({ act, at: "failed", title: "No plan was made", words: "The tool sent a plan the console cannot show. Nothing has changed.", tone: "crit" });
    } catch (e) {
      if (here()) setCard({ act, ...failed(e, "No plan was made") });
    }
  }, "plan");

  /** The tool has the request and is not done. The list says when its rows have settled; only then, and only when something did change, is
   *  the same plan sent once more: the tool then has its answer and never makes a plan twice. */
  const wait = async (c: { act: SeveralAction; plan: SeveralPlan; undo?: boolean }, here: () => boolean): Promise<{ answer?: unknown; went?: Went[] } | null> => {
    const end = Date.now() + LOOK_FOR_MS, url = source ? pageApi(plugin, source) : null;
    let still = 0;
    while (url && Date.now() < end) {
      await new Promise((go) => setTimeout(go, LOOK_MS));
      if (!here()) return null;
      const page = await qc.fetchQuery({ queryKey: ["plugins", plugin, "page", source], queryFn: () => getPage(url), staleTime: 0, retry: false }).catch(() => null);
      if (!here()) return null;
      if (!page) continue;
      const { moving, went } = fromRows(c.plan.things, page.rows || []), so = went.filter((w) => w.ok).length;
      setCard({ ...c, at: "run", so });
      // Two quiet looks in a row: a tool may need a moment before its rows say that they move.
      still = moving ? 0 : still + 1;
      if (so < went.length && still < 2) continue;
      if (!so) return { went };
      const answer = await postJson<{ status: string }>(api, { plan: c.plan.plan }).catch(() => null);
      if (!answer) return { went };
      if (answer.status !== "accepted") return { answer };
    }
    return {};
  };

  const apply = (c: { act: SeveralAction; plan: SeveralPlan; undo?: boolean }) => once(async () => {
    const mine = ++turn.current, here = () => turn.current === mine;
    setCard({ ...c, at: "run" });
    setOn(new Set());
    try {
      let answer: unknown = await postJson<unknown>(api, { plan: c.plan.plan }), went: Went[] | undefined;
      const status = () => (answer as { status?: unknown } | null)?.status;
      if (status() === "accepted") {
        changed();
        const end = await wait(c, here);
        if (!end) return;
        if (!end.answer && !end.went) { setCard({ act: c.act, at: "said", words: "This is taking long. The list shows how it goes." }); return; }
        answer = end.answer ?? {}; went = end.went;
      }
      changed();
      if (!here()) return;
      const said = answer as { status?: string; message?: string; undo_plan?: unknown };
      if (said.status === "held" || said.status === "started") {
        setCard({ act: c.act, at: "said", words: said.message || "It waits for another step before anything changes." });
        return;
      }
      went ??= howItWent(c.plan.things, answer);
      const back = c.undo ? null : undoOf(c.plan, went, said.undo_plan);
      setCard({ ...c, at: "done", went, words: said.message, back: back && several.actions.some((a) => a.plan.action === back.plan.action) ? back : null });
    } catch (e) {
      if (unsure(e) || (e instanceof ApiError && [404, 409, 410].includes(e.status))) changed();
      const f = failed(e, unsure(e) ? "It is not known how this went" : "Nothing was changed");
      if (here()) setCard({ act: c.act, ...f, next: f.next ?? (unsure(e) ? "Look at the list before you try again." : undefined) });
      else toast(f.words, "crit");
    }
  }, "apply");

  const openForm = (f: FormButton) => {
    const saved = () => setOn(new Set()), own = picked.length === 1 ? ownForm(f, picked[0]) : undefined;
    if (own) return run({ ...own, ticked: { saved } }, source ? { source, row: picked[0].key } : undefined);
    const { form, body } = forTicked(f, picked);
    run({ key: f.key, label: f.label, form, ticked: { body, saved } });
  };
  /** Ticks more rows, as far as one plan can take. */
  const add = (more: PageRow[]) => setOn((was) => {
    const now = new Set(was);
    for (const r of more) if (r.pick?.name && (!several.most || now.size < several.most)) now.add(r.key);
    return now;
  });
  const can = found.filter((r) => r.pick?.name), here = shown.filter((r) => r.pick?.name), all = here.length > 0 && here.every((r) => on.has(r.key));
  const rest = forms.length > 0 && can.length > MANY_ROWS && can.some((r) => !on.has(r.key)) && (!several.most || picked.length < several.most);
  const above = forms.length > 0 && here.length > 0 && (
    <label className="no-print flex items-center gap-3 border-b border-line px-[18px] py-2.5 text-caption text-muted">
      <input type="checkbox" checked={all} aria-label={`Pick every ${noun.one} shown`} className="touch-44 size-[18px] shrink-0 accent-accent-solid"
        onChange={() => (all ? setOn((was) => new Set([...was].filter((k) => !here.some((r) => r.key === k)))) : add(here))} />
      {doc.several_form?.hint || `Tick ${noun.many} to change several at once.`}
    </label>
  );

  const close = () => {
    turn.current++;
    if (card?.at === "run") toast("This goes on without the card. The list shows how it goes.", "info");
    setCard(null);
  };
  const bar = picked.length > 0 && (
    <div className="no-print sticky bottom-[calc(72px+env(safe-area-inset-bottom))] z-10 md:bottom-3 mt-3 flex flex-wrap items-center gap-2.5 rounded-card border border-accent bg-panel px-[18px] py-3 shadow-[var(--shadow)]"
      role="group" aria-label="What you picked">
      <b className="font-semibold" aria-live="polite">{picked.length.toLocaleString("en-US")} picked</b>
      {rest && <button type="button" className="touch-44 font-medium text-accent hover:underline" onClick={() => add(can)}>
        {several.most && can.length > several.most ? `Pick the first ${several.most.toLocaleString("en-US")}` : `Pick all ${can.length.toLocaleString("en-US")} that fit`}
      </button>}
      <button type="button" className="touch-44 font-medium text-accent hover:underline" onClick={() => setOn(new Set())}>Clear</button>
      <span className="min-w-0 flex-[1_1_200px] text-warn [overflow-wrap:anywhere]" role="status">{stop}</span>
      {several.actions.map((a) => <Button key={a.key} disabled={!!stop} onClick={() => plan(a)}>{a.label}</Button>)}
      {forms.map((f) => <Button key={`form ${f.key}`} variant="primary" disabled={!!stop} onClick={() => openForm(f)}>{f.label}</Button>)}
    </div>
  );
  const undo = (c: Extract<Card, { at: "done" }>) => {
    turn.current++;
    setCard({ act: several.actions.find((a) => a.plan.action === c.back!.plan.action)!, at: "plan", plan: c.back!, undo: true });
  };
  return { ticks, over: above, bar, quiet, card: <SeveralCard card={card} many={many} noun={noun.many} close={close} apply={apply} undo={undo} /> };
}

function SeveralCard({ card, many, noun, close, apply, undo }: {
  card: Card | null; many: (n: number) => string; noun: string; close: () => void;
  apply: (c: { act: SeveralAction; plan: SeveralPlan; undo?: boolean }) => void; undo: (c: Extract<Card, { at: "done" }>) => void;
}) {
  let title = "", body: ReactNode = null, footer: ReactNode = null;
  const end = (label = "Close") => <div className="flex justify-end"><Button variant="primary" onClick={close}>{label}</Button></div>;
  if (card) {
    const { act } = card, verb = act.label.toLowerCase(), did = act.did || "Changed", doing = act.doing || "Changing";
    if (card.at === "asking") {
      title = `${act.label} several ${noun}`;
      body = <p role="status" className="text-muted">Working out the exact changes…</p>;
    } else if (card.at === "failed") {
      title = card.title;
      body = <Problem error={new Error(card.words)} tone={card.tone} details={card.details} next={card.next} />;
      footer = end();
    } else if (card.at === "none") {
      title = `Nothing to ${verb}`;
      body = <div className="flex flex-col gap-3"><p>None of the {noun} you picked can be {did.toLowerCase()} here.</p><LeftOut left={card.left} /></div>;
      footer = end();
    } else if (card.at === "said") {
      title = `${doing} several ${noun}`;
      body = <p><Said text={card.words} /></p>;
      footer = end();
    } else if (card.at === "plan") {
      const p = card.plan, n = many(p.things.length);
      title = `${act.label} ${n}?`;
      body = (
        <div className="flex flex-col gap-3">
          <ul aria-label="The plan" className="flex flex-col [&>li+li]:border-t [&>li]:border-line">
            {p.things.map((t) => (
              <li key={t.id} className="flex items-start justify-between gap-3.5 py-2">
                <div className="min-w-0 [overflow-wrap:anywhere]">{t.name}{t.where && <div className="text-caption text-muted">{t.where}</div>}</div>
                {p.kind && <span className="shrink-0">{typeof t.month === "number" ? <>{p.kind} <span className="font-mono text-[13px]">{dollars(t.month)}</span> a month</> : "price not known"}</span>}
              </li>
            ))}
          </ul>
          {p.sum && <p className="font-medium">{p.sum}</p>}
          <LeftOut left={p.left} />
          {p.notes.length > 0 && <div aria-label="Notes" role="group" className="flex flex-col gap-1 rounded-tile bg-warn-soft px-3.5 py-2.5 text-[13.5px] [overflow-wrap:anywhere]">{p.notes.map((x, i) => <p key={i}>{x}</p>)}</div>}
          {p.technical.length > 0 && <div className="rounded-tile border border-line"><FoldedFact f={{ label: "Technical details", details: "The exact calls, in order.", value: p.technical.join("\n"), copy: true, fold: true }} /></div>}
        </div>
      );
      footer = (
        <ButtonRow end>
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" onClick={() => apply({ act, plan: p, undo: card.undo })}>{act.label} {n}</Button>
        </ButtonRow>
      );
    } else if (card.at === "run") {
      const all = card.plan.things.length, so = card.so || 0;
      title = `${doing} ${many(all)}`;
      body = (
        <div className="flex flex-col gap-3">
          <p>{all > 1 ? "One after another, then all are read back. " : ""}This can take a few minutes.</p>
          <Progress label={title} done={so} of={all} smooth={false} />
          <p role="status" className="flex items-center gap-1.5 text-caption text-muted"><Loader2 className="size-3.5 animate-spin motion-reduce:hidden" aria-hidden />{so} of {all} so far.</p>
        </div>
      );
      footer = <p className="text-caption text-muted">Keep this page open until it is done.</p>;
    } else {
      const { went, plan } = card, ok = went.filter((w) => w.ok).length;
      title = ok === went.length ? `${did} ${many(ok)}` : ok ? `${did} ${ok} of ${many(went.length)}` : `None was ${did.toLowerCase()}`;
      body = (
        <div className="flex flex-col gap-3">
          <ul aria-label="How it went" className="flex flex-col [&>li+li]:border-t [&>li]:border-line">
            {went.map((w) => (
              <li key={w.id} className="flex items-start justify-between gap-3.5 py-2">
                <div className="min-w-0 [overflow-wrap:anywhere]">{w.name}{w.why && <div className="text-caption text-crit">{w.why}</div>}</div>
                <StatusPill tone={!w.ok ? "warn" : w.state === "running" ? "ok" : "muted"}>{w.ok ? (w.state || did).replace(/^./, (c) => c.toUpperCase()) : "Did not work"}</StatusPill>
              </li>
            ))}
          </ul>
          <LeftOut left={plan.left} />
          {ok < went.length && card.words && <FoldedText short summary="text-caption text-muted" title="Details"><p className="mt-1 text-caption [overflow-wrap:anywhere]"><Said text={card.words} /></p></FoldedText>}
        </div>
      );
      footer = (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {card.back && <p className="min-w-0 flex-[1_1_220px] text-caption text-muted">Undo works once, for 24 hours. It shows a plan first.</p>}
          {card.back && <Button onClick={() => undo(card)}>Undo</Button>}
          <Button variant="primary" onClick={close}>Close</Button>
        </div>
      );
    }
  }
  return <Sheet open={card !== null} onOpenChange={(o) => !o && close()} title={title} wide footer={footer}>{body}</Sheet>;
}

function LeftOut({ left }: { left: Left[] }) {
  const [all, setAll] = useState(false);
  if (!left.length) return null;
  const shown = all ? left : left.slice(0, LEFT_SHOWN);
  return (
    <div className="rounded-tile bg-panel-2 px-3.5 py-2.5 text-[13.5px]" role="group" aria-label="Left out">
      <p className="font-semibold">Left out, {left.length}</p>
      <ul className="list-disc ps-4 [overflow-wrap:anywhere]">{shown.map((l, i) => <li key={l.id || i}><span className="font-medium">{l.name}</span> {l.why}</li>)}</ul>
      {left.length > shown.length && <button type="button" className="touch-44 mt-1 font-medium text-accent hover:underline" onClick={() => setAll(true)}>Show all {left.length}</button>}
    </div>
  );
}
