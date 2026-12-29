import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ChoiceCard, type Choice } from "@/components/blocks/choice-card";
import { PageHead, Problem } from "@/components/blocks/page-head";
import { DetailLoader, usePluginActions } from "@/components/blocks/plugin-kit";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { Card } from "@/components/ui/card";
import { OutLink } from "@/components/ui/out-link";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill, type Tone } from "@/components/ui/status-pill";
import { usePressing } from "@/lib/once";
import type { PluginInfo } from "@/lib/plugins";
import { checkAgain, leads, readAgain, SCREENS, setOnly, type Screen, type ScreenButton, type ScreenRow, type ToolCard } from "@/lib/setup-screens";
import { toolPath, toolSetupPath, usePress } from "@/lib/tool-page";
import { cn } from "@/lib/utils";
import { PART, RemoveCard, ToolConnection, W, wordsOf, type Tool } from "@/pages/aws-connection";
import { useToast } from "@/shell/toast";
import { AccountCard, EXAMPLE, useTurn } from "./account-card";

// A tool's settings as cards the tool sends (GET /v1/setup/screen), with the console's own part for its AWS connection.

/** The console's colour for a tool's word; an unknown word is grey. */
export const toneOf = (t: string): Tone => (t === "ok" ? "ok" : t === "attention" ? "warn" : t === "broken" ? "crit" : "muted");
const DOT: Record<Tone, string> = { ok: "bg-ok", warn: "bg-warn", crit: "bg-crit", info: "bg-info", muted: "bg-muted" };
const NOTE: Record<Tone, string> = { ok: "bg-ok-soft", warn: "bg-warn-soft", crit: "bg-crit-soft", info: "bg-info-soft", muted: "bg-panel-2" };

/** Turn off for now, or disconnect for good. */
function offChoices(t: Tool, full: string, turn: (did: "pause" | "disconnect") => Promise<void>): Choice[] {
  const w = wordsOf(t), stack = t.stack?.stack ?? w.stack;
  const now: Choice = { value: "pause", label: W.pause, suggested: true, line: "Connect again with one press. The key stays on this computer.",
    will: [`Tidewater sends nothing more to AWS for ${w.name}`, "Its pages say it is off", w.stops.replace("can no longer", "can’t").replace(/\.$/, "")],
    wont: [w.kept.replace(/\.$/, ""), "What you set here is kept"], undo: `Press ${W.resume}.`, details: "Nothing is sent to AWS.", button: W.pause,
    done: `${w.name} is off for now.`, after: `Press ${W.resume} whenever you like.`, run: () => turn("pause") };
  const good: Choice = { value: "disconnect", label: "Disconnect for good", line: "To use it again you go through setup again.",
    will: [`This computer deletes its ${w.name} sign-in key`, "You get a link to delete the stack in AWS yourself"], wont: [w.stays.replace(/\.$/, "")],
    undo: "Set it up again.", details: `Removes this computer’s sign-in key for ${full}.${stack ? `\nThen in AWS: delete stack ${stack}` : ""}`, button: "Disconnect",
    done: `${w.name} is disconnected.`, after: stack ? `Last step, in AWS: delete the stack ${stack}.` : "", run: () => turn("disconnect") };
  return t.state === "on" && t.canPause ? [now, good] : [good];
}

/** Set up again while this computer still holds a key: Disconnect as it is there today, then setup from its first step. */
function againChoice(t: Tool, turn: (did: "disconnect") => Promise<void>, start: () => void): Choice {
  const w = wordsOf(t), stack = t.stack?.stack ?? w.stack;
  return { value: "again", label: "Start setup again", line: "You make a new stack in AWS. The old one has to be deleted there first.",
    will: [`This computer deletes its ${w.name} sign-in key`, "Setup starts again at its first step"], wont: [w.kept.replace(/\.$/, ""), "The old stack stays until you delete it in AWS"],
    undo: "Finish setup, and it is connected again.", details: `Removes this computer’s ${w.name} sign-in key.\nNothing is sent to AWS.${stack ? `\nThen in AWS: delete stack ${stack}, if it is still there` : ""}`,
    button: "Start setup again", done: `${w.name} is disconnected.`, after: stack ? `If the stack ${stack} is still in AWS, delete it before you make a new one.` : "", run: () => turn("disconnect"), then: start };
}

/** A tool's settings as the cards it sends: its account, what Tidewater may do, what is set up and how to turn it off. */
export function ToolScreen({ info, screen }: { info: PluginInfo; screen: Screen }) {
  const tool = info.id;
  const qc = useQueryClient();
  const go = useNavigate();
  const toast = useToast();
  const press = usePress(tool);
  const { found, turn } = useTurn(tool);
  const { pressed: busy, problem: wrong, press: send } = usePressing();
  const [card, setCard] = useState<{ kind: "account" | "level"; card: ToolCard } | { kind: "off" | "again"; /** As it stood when the card opened: the card stays the same while its change is made. */ tool: Tool } | null>(null);
  const [page, setPage] = useState<{ source: string; title: string } | null>(null);
  const actions = usePluginActions(tool, () => void qc.invalidateQueries({ queryKey: ["plugins", tool] }));
  // The list in Settings > AWS connection leads to the part that turns the tool off.
  const off = useRef<HTMLDivElement>(null);
  const wanted = useLocation().hash === `#${PART}`;
  useEffect(() => { if (wanted) off.current?.scrollIntoView?.({ block: "start" }); }, [wanted]);

  const run = (key: string, work: () => Promise<unknown>) => void send(work, { key });
  /** What a button does; nothing for one this console has no answer to, and it is then not drawn. */
  const does = (b: ScreenButton): (() => void) | null => {
    if (b.card) return () => setCard({ kind: b.card!.goes === "change-level" ? "level" : "account", card: b.card! });
    if (b.opens) return () => setPage({ source: b.opens, title: b.label });
    if (b.goes === "turn-off") return found && (found.state === "on" || found.state === "paused") ? () => setCard({ kind: "off", tool: found }) : null;
    // Setup starts only for a tool that is not connected: one whose key AWS refuses is disconnected here first, after a yes.
    if (b.goes === "setup") return () => (found && ["on", "failed", "paused", "gone"].includes(found.state) ? setCard({ kind: "again", tool: found }) : go(toolPath(tool)));
    if (b.goes) return Object.hasOwn(SCREENS, b.goes) && leads(b.goes) ? () => go(SCREENS[b.goes](tool)) : null;
    const path = b.call?.path.split("?")[0] ?? "", on = b.call?.body?.on;
    if (path.endsWith("/only-account") && typeof on === "boolean") return () => run(b.key, async () => { toast(await setOnly(tool, on) || "Saved.", "ok"); await readAgain(qc, tool); });
    if (path === "/v1/settings/page") return () => run(b.key, () => checkAgain(qc, tool));
    if (path.endsWith("/resume") && found) return () => run(b.key, async () => { await turn("resume"); toast(W.resumed(wordsOf(found).name), "ok"); });
    return null;
  };
  // Plain functions, not parts of their own: a part made anew at each drawing loses a press and the keyboard's place.
  const button = (b: ScreenButton, of?: string) => {
    if (b.url) return <Button key={b.key} asChild><OutLink href={b.url}>{b.label}<ExternalLink aria-hidden /></OutLink></Button>;
    const act = does(b);
    return act && <Button key={b.key} variant={b.primary ? "primary" : "default"} disabled={!!busy} aria-label={of ? `${b.label}: ${of}` : undefined} onClick={act}>{b.label}</Button>;
  };
  const buttons = (of: ScreenButton[]) => (of.length ? <ButtonRow className="mt-3.5">{of.map((b) => button(b))}</ButtonRow> : null);
  const words = (r: ScreenRow) => (r.endsIn && r.line.includes(r.endsIn) ? <>{r.line.split(r.endsIn)[0]}<b className="font-semibold">{r.endsIn}</b>{r.line.split(r.endsIn).slice(1).join(r.endsIn)}</> : r.line);
  const lines = (r: ScreenRow) => <>{words(r)}{r.why && <span className="block text-caption text-muted">{r.why}</span>}</>;

  const level = card?.kind === "level" ? card.card : null;
  const levels: Choice[] = level?.choices.map((c) => ({ ...c, will: ["You get a setup file with the change filled in, and the way to AWS", "You read it there and press the Submit button", "Tidewater checks it, and the pages follow"],
    wont: [wordsOf({ tool, name: info.name }).kept.replace(/\.$/, ""), "Nothing changes before your yes in AWS"], undo: "Change it back here, the same way.",
    details: `CloudFormation: update the stack ${found?.stack?.stack ?? wordsOf({ tool, name: info.name }).stack ?? ""}, Level`, button: "Go on to AWS",
    done: screen.example && !info.setup_page ? EXAMPLE : "The change is ready.", after: screen.example && !info.setup_page ? "" : "The next page takes you to AWS.",
    run: async () => {
      if (!info.setup_page) { if (screen.example) return; throw new Error("This tool’s level cannot be changed from here."); }
      const at = await press("change");
      if (at.page.levels.find((l) => l.value === c.value)?.asks?.length) return;   // it asks for something, on the next page
      await press("level", { level: c.value });
    },
    then: () => { if (info.setup_page) go(toolSetupPath(tool), { state: { level: c.value } }); } })) ?? [];
  // What is left to do after a disconnect, or what failed, is told by the cards there are today.
  const told = !!found && (["left", "failed", "gone"].includes(found.state) || !!found.trouble);

  return (
    <>
      <PageHead title={screen.title} pills={false} extra={screen.pill && <StatusPill tone={toneOf(screen.pill.tone)}>{screen.pill.label}</StatusPill>} />
      {wrong != null && <Problem error={wrong} />}
      {screen.note && (
        <div role={screen.note.tone === "broken" ? "alert" : "status"} className={cn("rounded-tile px-4 py-3", NOTE[toneOf(screen.note.tone)])}>
          <b className="font-semibold">{screen.note.title}</b> {screen.note.line}{buttons(screen.note.buttons)}
        </div>
      )}
      {told && <ToolConnection tool={tool} />}
      {screen.cards.map((c) => (
        <Card key={c.key || c.title} className="scroll-mt-20">
          <div ref={c.key === "off" ? off : undefined} id={c.key === "off" && !told ? PART : undefined} className="scroll-mt-20">
            <h2 className={c.rows.length ? "card-label mb-1" : "font-medium"}>{c.title}</h2>
            {c.line && <p className="mt-1 text-muted">{c.line}</p>}
            {c.rows.map((r) => (c.key === "account" ? (
              <div key={r.key} data-setting={r.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-t border-line py-2.5 first-of-type:border-t-0 sm:grid-cols-[150px_minmax(0,1fr)_auto]">
                <span className="text-muted max-sm:col-span-2 max-sm:text-caption">{r.label}</span>
                <span className="[overflow-wrap:anywhere]">{lines(r)}</span>
                <span>{r.button && button(r.button, r.label)}</span>
              </div>
            ) : (
              <div key={r.key} data-setting={r.key} className="flex flex-wrap items-center gap-3 border-t border-line py-3 first-of-type:border-t-0">
                {r.tone && <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[toneOf(r.tone)])} />}
                <div className="min-w-0 flex-[1_1_60%] [overflow-wrap:anywhere]"><b className="block font-semibold">{r.label}</b><span className="block text-[13px] text-muted">{lines(r)}</span></div>
                {r.button && button(r.button, r.label)}
              </div>
            )))}
            {buttons(c.buttons)}
          </div>
        </Card>
      ))}
      {found && !told && <RemoveCard t={found} onDisconnect={() => setCard({ kind: "off", tool: found })} />}
      {card?.kind === "account" && <AccountCard tool={tool} card={card.card} example={screen.example} onClose={() => setCard(null)} />}
      {level && <ChoiceCard title={level.title} intro={level.intro} choices={levels} picked={level.picked} onClose={() => setCard(null)} />}
      {card?.kind === "off" && <ChoiceCard title={card.tool.state === "paused" ? `Disconnect ${screen.title}` : `Turn ${screen.title} off`} intro={`${wordsOf(card.tool).kept} AWS bills them as before.`}
        choices={offChoices(card.tool, screen.title, turn)} onClose={() => setCard(null)} />}
      {card?.kind === "again" && <ChoiceCard title={`Set up ${screen.title} again`} intro={wordsOf(card.tool).kept} choices={[againChoice(card.tool, turn, () => go(toolPath(tool)))]} onClose={() => setCard(null)} />}
      {page && <Sheet open onOpenChange={(o) => !o && setPage(null)} title={page.title} wide tall>
        <DetailLoader plugin={tool} source={page.source} run={actions.run} back={() => setPage(null)} to="the settings" /></Sheet>}
      {actions.panel}
    </>
  );
}
