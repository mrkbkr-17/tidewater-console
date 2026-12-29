import * as Dialog from "@radix-ui/react-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { FieldSteps } from "@/components/blocks/field-steps";
import { NOT_PLUGGED_IN, NotHere, notHere } from "@/components/blocks/not-here";
import { Loading, PageHead, Problem } from "@/components/blocks/page-head";
import { usePluginActions } from "@/components/blocks/plugin-kit";
import { ReadProblem, useFailure, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { Card } from "@/components/ui/card";
import { CopyTextButton } from "@/components/ui/copy-box";
import { OutLink } from "@/components/ui/out-link";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { useOnce } from "@/lib/once";
import { settingsPath, usePlugins } from "@/lib/plugins";
import { isTeam, useMe } from "@/lib/queries";
import { checkSteps, readSteps, stepsKey, stepsPath, type SendCard, type StepButton, type StepScreen } from "@/lib/step-screen";
import { placeOf, tabOf } from "@/lib/tool-places";
import { olderTool } from "@/lib/tool-settings";
import { wordsOf } from "@/pages/aws-connection";
import { SaidBox } from "@/components/blocks/said-box";
import { useItemName } from "@/shell/item-name";
import { useToast } from "@/shell/toast";

// Settings > a tool > the steps somebody does outside the console (Redshift's "See everyone's queries"): copy a
// line, run it in AWS or send it to somebody who can, then check it here. For any tool that answers GET /v1/setup/queries; the words are the tool's.

/** The console's own few words here; all others are the tool's. */
export const Q = {
  back: (n: string) => `${n} settings`, what: "Setup step",
  gone: (n: string) => `${n} does not have this screen yet. A newer version of it may.`, checking: "Checking…", copied: "Copied.", show: (n: string) => `Show ${n}`,
} as const;

/** The look of a text to copy. */
const TEXT = "m-0 whitespace-pre-wrap rounded-[10px] border border-line bg-[var(--bg)] px-3 py-2.5 font-mono text-[12.5px] leading-[1.6] [overflow-wrap:anywhere]";

/** The button that copies a text, with a short message once it is copied. */
function CopyButton(of: { label: string; text: string; shown?: () => HTMLElement | null | undefined; primary?: boolean }) {
  const toast = useToast();
  return <CopyTextButton {...of} done={() => toast(Q.copied, "ok")} />;
}

/** A text to send to somebody else, in a card with its own Copy. Nothing is sent from here. */
function SendSheet({ card, close }: { card: SendCard; close: () => void }) {
  const shown = useRef<HTMLPreElement>(null);
  return (
    <Sheet open whole title={card.title} onOpenChange={(o) => { if (!o) close(); }}
      footer={<ButtonRow end><Dialog.Close asChild><Button>{card.close}</Button></Dialog.Close><CopyButton primary label={card.copy} text={card.text} shown={() => shown.current} /></ButtonRow>}>
      {card.intro && <p className="mb-3">{card.intro}</p>}
      <pre ref={shown} className={TEXT}>{card.text}</pre>
    </Sheet>
  );
}

/** The page: the steps, their buttons and the check. The check only looks in AWS; anything that changes goes through the plan card. */
export function StepScreenPage() {
  const { plugin = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const which = params.get("warehouse") ?? "", example = params.get("example") ?? "";
  const me = useMe(), team = isTeam(me.data);
  const list = usePlugins(me.data).data, info = list?.plugins.find((p) => p.id === plugin);
  const w = wordsOf({ tool: plugin, name: info?.section?.label || info?.name || plugin });
  const qc = useQueryClient(), once = useOnce();
  const q = useQuery({ queryKey: stepsKey(plugin, which, example), enabled: team, retry: false, queryFn: () => readSteps(plugin, which, example) });
  const failure = useFailure(`steps ${plugin}`, q);
  // What the last check said is kept as long as its warehouse is shown: read again, the screen would not say that it was looked at.
  const [checked, setChecked] = useState<{ doc: StepScreen; example: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [trouble, setTrouble] = useState<unknown>(null);
  const [card, setCard] = useState<SendCard | null>(null);
  const actions = usePluginActions(plugin, () => { setChecked(null); void qc.invalidateQueries({ queryKey: ["plugins", plugin] }); });
  const lines = useRef(new Map<string, HTMLPreElement>());   // each step's text on the page, by the step's key
  const d = checked && checked.example === example && checked.doc.which === which ? checked.doc : q.data;
  useItemName(d?.title || Q.what);

  if (me.isLoading) return <Loading what="the settings" />;
  if (!d && failure && olderTool(failure)) return <NotHere list={list} plugin={plugin} tool={info} gone={info || notHere(list, plugin).waiting ? Q.gone(w.name) : NOT_PLUGGED_IN} />;

  const look = (warehouse: string) => once(async () => {
    setChecking(true); setTrouble(null);
    try {
      const doc = await checkSteps(plugin, warehouse, example);
      setChecked({ doc: { ...doc, which: doc.which || warehouse }, example });
      // The same warehouse stays, also after a reload: left out of the address, the next one with this step to do would show.
      setParams((p) => { p.set("warehouse", doc.which || warehouse); return p; }, { replace: true });
      window.scrollTo?.({ top: 0, behavior: "smooth" });
      void qc.invalidateQueries({ queryKey: ["plugins", plugin, "page"] });
    } catch (e) { setTrouble(e); } finally { setChecking(false); }
  });
  /** step: the one whose card the button stands in; under the title there is none. */
  const press = (b: StepButton, step?: string) => {
    const variant = b.primary ? "primary" as const : "default" as const;
    if (b.copy) {
      const from = d?.steps.find((s) => s.text === b.copy && (!step || s.key === step))?.key;
      return <CopyButton key={b.label} label={b.label} text={b.copy} shown={from === undefined ? undefined : () => lines.current.get(from)} primary={b.primary} />;
    }
    if (b.url) return <Button key={b.label} variant={variant} asChild><OutLink href={b.url}>{b.label}<ExternalLink aria-hidden /></OutLink></Button>;
    if (b.card) return <Button key={b.label} variant={variant} onClick={() => setCard(b.card)}>{b.label}</Button>;
    if (b.check) return <Button key={b.label} variant={variant} disabled={checking} onClick={() => look(b.check)}>{checking ? Q.checking : b.label}</Button>;
    if (b.plan) return <Button key={b.label} variant={variant} onClick={() => actions.run({ key: "step", label: b.label, plan: b.plan! })}>{b.label}</Button>;
    const to = tabOf(b.opens, info) || placeOf(b.goes, plugin, !!me.data?.sample);
    return to ? <Button key={b.label} variant={variant} asChild><Link to={to}>{b.label}</Link></Button> : null;
  };
  // A row with no button this console can follow is not drawn at all.
  const row = (buttons: StepButton[], step?: string) => { const all = buttons.map((b) => press(b, step)).filter(Boolean); return all.length ? <div className="flex flex-wrap items-center gap-2">{all}</div> : null; };
  const steps = (doc: StepScreen) => doc.steps.map((s) => (
    <Card key={s.key} className="flex flex-col gap-3">
      <h2 className="font-semibold">{s.title}</h2>
      {s.text && <pre ref={(el) => { if (el) lines.current.set(s.key, el); else lines.current.delete(s.key); }} className={TEXT}>{s.text}</pre>}
      {s.line && <p className="text-muted">{s.line}</p>}
      {row(s.buttons, s.key)}
    </Card>
  ));
  return (
    <div className="flex flex-col gap-4" data-unread={failure ? "" : undefined}>
      <div className="flex flex-col gap-2">
        <Link to={settingsPath(plugin)} className="touch-44 inline-flex items-center gap-1.5 self-start text-[13px] text-accent hover:underline"><ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden />{Q.back(w.name)}</Link>
        <PageHead title={d?.title || Q.what} pills={false} extra={d?.pill ? <StatusPill tone={d.pill.tone}>{d.pill.text}</StatusPill> : undefined} sub={d?.line ? <span className="block max-w-[70ch]">{d.line}</span> : undefined} />
      </div>
      {!!failure && !checked && <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} />}
      {!!trouble && <Problem error={trouble} />}
      {!d && !failure && <Waiting what="this step" tool={w.name} />}
      {d?.note && <SaidBox note={d.note} tone={d.note.tone} />}
      {d && row(d.buttons)}
      {d && (d.open && d.steps.length ? <FieldSteps plugin={plugin} source={d.open}>{steps(d)}</FieldSteps> : steps(d))}
      {d?.more && <p className="text-[13px] text-muted">{d.more.line} <Link to={`${stepsPath(plugin)}?warehouse=${encodeURIComponent(d.more.value)}`} className="touch-44 font-medium text-accent hover:underline">{Q.show(d.more.name)}</Link></p>}
      {card && <SendSheet card={card} close={() => setCard(null)} />}
      {actions.panel}
    </div>
  );
}
