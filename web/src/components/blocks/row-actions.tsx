import * as Menu from "@radix-ui/react-dropdown-menu";
import { useQueryClient } from "@tanstack/react-query";
import { Ellipsis, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { sentence } from "@/components/blocks/form-kit";
import { Problem } from "@/components/blocks/page-head";
import { applyWords, hasStarted, Spinner } from "@/components/blocks/plugin-kit";
import { Button } from "@/components/ui/button";
import { ApiError, postJson } from "@/lib/api";
import { askPlan } from "@/lib/ask-plan";
import { busyWords } from "@/lib/busy";
import { pageDirection } from "@/lib/direction";
import { unsure } from "@/lib/lost";
import { refusalWords } from "@/lib/refusal";
import { actionVariant, cleanPlanAnswer, type Action, type PageRow } from "@/lib/plugins";
import { sendTabEvent } from "@/lib/tabs";
import { cn, wrapsWhenLong } from "@/lib/utils";
import { useToast } from "@/shell/toast";

// A row's own buttons (contract section 4, "Row buttons and columns"). Up to two
// are drawn on the row, the rest behind "•••". An action with `ask` is light: it asks in the row itself, then the console
// makes the plan and applies it, by the same two calls as the plan card. Whatever a person must read or type first
// (a cost, notes, a name, a red plan) still opens the card.

/** The buttons a row shows by itself. */
export const SHOWN = 2;

/** Opens the card for a row's button. */
export type Act = (r: PageRow, a: Action) => void;
/** Makes and applies a light action's plan without a card; it ends once the list has been read again. */
export type Light = (r: PageRow, a: Action) => Promise<void>;

const isLight = (a: Action) => !!a.ask && !!a.plan;

/** A row's buttons, or in their place the question a light action asks. All wait while the row is busy or one of them is under way. */
export function RowActions({ r, act, light, className }: { r: PageRow; act: Act; light: Light; className?: string }) {
  const acts = r.actions || [];
  const busy = busyWords(r);
  const [asking, setAsking] = useState<string | null>(null);
  const [going, setGoing] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const asked = busy || going ? undefined : acts.find((a) => a.key === asking && isLight(a) && !a.not_now);
  // The question goes when the row moves on without it, and does not come back by itself.
  useEffect(() => { if (asking && !asked) setAsking(null); }, [asking, asked]);
  // The keyboard goes to the safe answer, and back to the button that asked.
  const on = !!asked, was = useRef(on), last = useRef("");
  useLayoutEffect(() => {
    if (asked) last.current = asked.key;
    if (was.current === on) return;
    was.current = on;
    const all = [...(box.current?.querySelectorAll<HTMLElement>("[data-act]") || [])];
    if (on) all.find((x) => x.dataset.act === "keep")?.focus();
    else if (!document.activeElement || document.activeElement === document.body) {
      (all.find((x) => x.dataset.act === `do ${last.current}`) || all[all.length - 1])?.focus();
    }
  }, [on, asked]);
  if (!acts.length) return null;

  const press = (a: Action) => { if (going) return; if (isLight(a)) setAsking(a.key); else act(r, a); };
  const place = cn("flex shrink-0 items-center justify-end gap-1.5", className);
  if (asked) {
    return (
      <div ref={box} className={place} role="group" aria-label={`${asked.label}: ${r.title}`}
        onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setAsking(null); } }}>
        {/* The second press of a double click lands here, where the button was: it is no answer. */}
        <Button size="sm" variant={actionVariant(asked, "primary")} data-act="yes" className="max-lg:flex-1" onClick={(e) => {
          if (e.detail > 1) return;
          setAsking(null);
          setGoing(asked.key);
          void light(r, asked).finally(() => setGoing(null));
        }}>{asked.ask!.yes}</Button>
        <Button size="sm" data-act="keep" className="max-lg:flex-1" onClick={() => setAsking(null)}>{asked.ask!.no || "Cancel"}</Button>
      </div>
    );
  }
  const shown = acts.filter((a) => !a.menu).slice(0, SHOWN);
  const rest = acts.filter((a) => !shown.includes(a));
  return (
    <div ref={box} className={place} role="group" aria-label={`Buttons for ${r.title}`}>
      {shown.map((a, i) => (
        <Button key={i} size="sm" variant={actionVariant(a, "default")} data-act={`do ${a.key}`} className={cn("max-lg:flex-1", wrapsWhenLong(a.label))}
          disabled={!!busy || !!a.not_now} aria-disabled={going ? true : undefined} aria-busy={!!busy || going === a.key || undefined}
          title={busy ? `${busy}: waits until it settles` : a.not_now} onClick={() => press(a)}>
          {going === a.key && <Spinner />}{a.label}
        </Button>
      ))}
      {rest.length > 0 && (
        <Menu.Root dir={pageDirection()} modal={false}>
          <Menu.Trigger asChild>
            <Button size="sm" data-act="more" aria-label={`More for ${r.title}`} title="More" disabled={!!going}>
              {rest.some((a) => a.key === going) ? <Spinner /> : <Ellipsis aria-hidden />}
            </Button>
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content align="end" sideOffset={6} aria-label={`More for ${r.title}`}
              className="z-50 max-h-[60vh] min-w-[200px] max-w-[min(320px,calc(100vw-24px))] overflow-y-auto rounded-card border border-line bg-panel p-1 shadow-[var(--shadow)]">
              {rest.map((a, i) => {
                const why = busy && a.plan ? "Waits until it settles" : a.not_now;
                return (
                  <div key={a.key} className={cn(a.warn && i > 0 && "mt-1 border-t border-line pt-1")}>
                    <Menu.Item disabled={!!why} onSelect={() => press(a)}
                      className={cn("touch-44 flex min-h-9 cursor-pointer flex-col justify-center rounded-control px-2.5 py-1.5 text-[13.5px] outline-none [overflow-wrap:anywhere]",
                        "data-[highlighted]:bg-panel-2 data-[disabled]:cursor-default", a.warn ? "text-crit" : why && "text-muted")}>
                      {a.label}
                      {why && <span className="text-caption text-muted">{why}</span>}
                    </Menu.Item>
                  </div>
                );
              })}
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      )}
    </div>
  );
}

interface Trouble { words: string; tone: "crit" | "warn"; details?: string; next?: string }

/** Runs a light action after its yes: plan, then apply. `card` opens the plan card when there is something to read first. */
export function useLight(plugin: string, source: string | undefined, card: Act) {
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const toast = useToast();
  const qc = useQueryClient();
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const now = useRef({ plugin, source, card, toast, qc });
  useLayoutEffect(() => { now.current = { plugin, source, card, toast, qc }; });
  const light = useCallback<Light>(async (r, a) => {
    const { plugin, source, card, toast, qc } = now.current;
    const api = `/api/v1/plugins/${encodeURIComponent(plugin)}`;
    // Left the page meanwhile: how it went is said in a toast.
    const say = (t: Trouble) => { if (here.current) setTrouble(t); else toast(t.words, t.tone); };
    const no = `“${a.label}” did not work for ${r.title}.`;
    /** The list first, so the row's buttons wait until it shows what is there now; then the rest of this console. */
    const readAgain = async () => {
      const mine = ["plugins", plugin, "page", source];
      sendTabEvent({ kind: "changed", plugin });
      if (source) await qc.invalidateQueries({ queryKey: mine, exact: true });
      void qc.invalidateQueries({ queryKey: ["plugins"], predicate: (q) => JSON.stringify(q.queryKey) !== JSON.stringify(mine) });
    };
    setTrouble(null);
    let sent = false;
    try {
      const raw = await askPlan(plugin, a.plan!, () => here.current);
      const p = raw && typeof raw === "object" && typeof raw.status === "string" ? cleanPlanAnswer(raw) : null;
      if (p?.status === "refused") {
        say({ words: `${no} ${applyWords({ status: "refused", message: (raw as { message?: string }).message || "The tool declined this change." })}`, tone: "warn" });
        return;
      }
      if (p?.status === "nothing to do") {
        toast("Nothing to change: it is already as asked.", "info");
        await readAgain();
        return;
      }
      if (!p || !p.plan || typeof p.plan !== "object" || Array.isArray(p.plan)) {
        say({ words: `${no} The tool sent a plan the console cannot read; nothing was changed.`, tone: "crit" });
        return;
      }
      if (p.apply === null || p.confirm_name || p.cost || p.warn || p.notes?.length) {
        if (here.current) card(r, a);
        return;
      }
      // Left the page before the plan was there: nothing is sent that nobody can see.
      if (!here.current) return;
      sent = true;
      const answer = await postJson<{ status: string; message?: string; result?: unknown }>(`${api}/apply`, { plan: p.plan });
      const done = answer && typeof answer === "object" && typeof answer.status === "string" ? answer : { status: "not known", result: answer ?? undefined };
      if (done.status === "done") toast(`“${a.label}” went through for ${r.title}.`, "ok");
      else if (hasStarted(done)) toast(`${r.title}: ${applyWords(done)}`, "info");
      else {
        const failed = ["failed", "error", "refused"].includes(done.status);
        say({ words: `${failed ? no : `${r.title}:`} ${applyWords(done)}`, tone: done.status === "refused" || done.status === "held" ? "warn" : "crit",
          details: done.result === undefined ? undefined : JSON.stringify(done.result, null, 2) });
      }
      await readAgain();
    } catch (e) {
      const lost = sent && unsure(e);
      say({ words: `${lost ? `It is not known whether “${a.label}” went through for ${r.title}.` : no} ${sentence(e instanceof ApiError ? refusalWords(e, false) : e instanceof Error ? e.message : "The change could not be made.")}`,
        tone: e instanceof ApiError && e.status >= 400 && e.status < 500 ? "warn" : "crit",
        details: e instanceof ApiError ? e.details : undefined, next: e instanceof ApiError ? e.next : undefined });
      if (sent) await readAgain();
    }
  }, []);
  return { light, trouble, clear: () => setTrouble(null) };
}

/** Why a light action did not work, above the list; brought into sight, since its row may be far down. */
export function RowTrouble({ trouble, clear }: { trouble: Trouble; clear: () => void }) {
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => { at.current?.scrollIntoView?.({ block: "center" }); }, [trouble]);
  return (
    <div ref={at} className="flex items-start gap-2" data-testid="row-trouble">
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]"><Problem error={new Error(trouble.words)} tone={trouble.tone} details={trouble.details} next={trouble.next} /></div>
      <Button size="icon" variant="ghost" aria-label="Close this message" onClick={clear}><X aria-hidden /></Button>
    </div>
  );
}
