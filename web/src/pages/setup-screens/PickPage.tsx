import { ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { FieldSteps } from "@/components/blocks/field-steps";
import { Loading, Problem } from "@/components/blocks/page-head";
import { ReadProblem } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { Card } from "@/components/ui/card";
import { FoldedText } from "@/components/ui/folded";
import { ListPages } from "@/components/ui/list-pages";
import { OutLink } from "@/components/ui/out-link";
import { RoundFilter } from "@/components/ui/round-filter";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { usePressing } from "@/lib/once";
import { settingsPath, usePlugins } from "@/lib/plugins";
import { isTeam, useMe } from "@/lib/queries";
import { SEARCH_MAX } from "@/lib/limits";
import { sendPick, usePick, type Picked, type ScreenButton } from "@/lib/setup-screens";
import { cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/shell/toast";
import { AccountCard } from "./account-card";
import { toneOf } from "./ToolScreen";

// A tool's question which one to look after. For any tool that answers GET /v1/setup/warehouse; the words are the tool's.

const FIELD = "min-h-[34px] rounded-control border border-line bg-panel px-[11px] py-1.5 max-md:min-h-[44px]";
/** How long after the last letter the tool is asked. */
export const TYPING_MS = 300;

/** /settings/tools/<tool>/pick: which one to look after, the last question of a tool's setup. The tool searches and pages the list, so it may
 *  hold thousands. Picking changes nothing in AWS. */
export function PickPage() {
  const { plugin = "" } = useParams();
  const me = useMe();
  const team = isTeam(me.data);
  const list = usePlugins(me.data).data;
  const name = list?.plugins.find((p) => p.id === plugin)?.section?.label ?? "";
  const qc = useQueryClient();
  const go = useNavigate();
  const toast = useToast();
  const { busy, problem: wrong, setProblem: setWrong, press } = usePressing();
  const [region, setRegion] = useState("");
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [state, setState] = useState("all");
  const [page, setPage] = useState(1);
  const [mine, setMine] = useState<{ value: string; name: string } | null>(null);
  const [done, setDone] = useState<Picked | null>(null);
  const [account, setAccount] = useState(false);
  useEffect(() => {
    if (typed.trim() === search) return;
    const t = setTimeout(() => { setSearch(typed.trim()); setPage(1); }, TYPING_MS);
    return () => clearTimeout(t);
  }, [typed, search]);
  const q = usePick(plugin, { region, search, state, page }, team);
  const back = settingsPath(plugin);

  if (me.isLoading) return <Loading what="the page" />;
  const crumb = <p className="text-caption text-muted"><Link className="text-accent underline" to={back}>{name ? `${name} settings` : "Settings"}</Link> › Set up</p>;
  if (!q.data) return <div className="flex flex-col gap-4">{crumb}{q.error ? <ReadProblem error={q.error} again={q.refetch} asking={q.isFetching} /> : <Loading what="the list" />}</div>;
  const d = q.data;
  const picked = mine ?? d.picked;

  const use = (value: string | null) => press(async () => {
    const now = await sendPick(plugin, d.region.value, value);
    void qc.invalidateQueries({ queryKey: ["plugins"] });
    void qc.invalidateQueries({ queryKey: ["settings-aws-tools"] });
    if (now.picked) { setDone(now); return; }
    toast(now.message || now.title, "ok");
    go(back);
  });
  const button = (b: ScreenButton) => {
    if (b.url) return <Button key={b.key} asChild><OutLink href={b.url}>{b.label}<ExternalLink aria-hidden /></OutLink></Button>;
    const act = b.key === "again" ? () => press(q.fresh) : b.key === "without" ? () => use(null) : null;
    return act && <Button key={b.key} variant={b.primary ? "primary" : "default"} disabled={busy} onClick={() => void act()}>{b.label}</Button>;
  };
  const other = (r: string) => { setRegion(r); setTyped(""); setSearch(""); setState("all"); setPage(1); setMine(null); setWrong(null); };

  return (
    <div className="flex max-w-[860px] flex-col gap-4">
      <div>{crumb}<h1 className="page-title mt-1 text-title">{d.title}</h1>{d.state === "list" && <p className="mt-1 text-muted">{d.line}</p>}</div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="flex items-center gap-2 text-muted">{d.region.label}
          <select className={cn(FIELD, "text-fg")} value={d.region.value} disabled={busy} onChange={(e) => other(e.target.value)}>
            {[...new Set([d.region.value, ...d.region.choices])].sort().map((r) => <option key={r} value={r}>{r}</option>)}</select></label>
        <span className="text-caption text-muted">{d.account.line}</span>
        {d.account.card && <button type="button" className="touch-44 text-accent underline" onClick={() => setAccount(true)}>{d.account.label}</button>}
      </div>
      {d.notes.map((n) => <p key={n} className="rounded-tile bg-panel-2 px-4 py-2.5">{n}</p>)}
      {d.state === "list" ? (
        <>
          {(d.search || d.states.length > 0) && (
            <div className="flex flex-wrap items-center gap-2">
              {d.search && <input type="search" value={typed} maxLength={SEARCH_MAX} placeholder={d.search} aria-label={d.search} onChange={(e) => setTyped(e.target.value)} className={cn(FIELD, "flex-[1_1_220px]")} />}
              {d.states.map((s) => <RoundFilter key={s.value} size="text-[12px]" on={state === s.value} press={() => { setState(s.value); setPage(1); }}>{s.label}</RoundFilter>)}
            </div>
          )}
          {q.error ? <ReadProblem error={q.error} again={q.refetch} asking={q.isFetching} /> : d.nothing ? <Card><b className="font-semibold">{d.nothing.heading}</b> <span className="text-muted">{d.nothing.line}</span></Card> : (
            <Card className="overflow-hidden p-0 sm:p-0" aria-busy={q.isPlaceholderData || undefined}>
              <div role="radiogroup" aria-label={d.title} className="divide-y divide-line">
                {d.rows.map((r) => (
                  <label key={r.value} className={cn("flex cursor-pointer gap-3 px-4 py-3", picked?.value === r.value && "bg-accent-soft")}>
                    <input type="radio" name="pick" value={r.value} checked={picked?.value === r.value} onChange={() => setMine({ value: r.value, name: r.name })} className="mt-1 shrink-0 accent-accent-solid" />
                    <span className="min-w-0 flex-1"><b className="font-semibold [overflow-wrap:anywhere]">{r.name}</b><small className="block text-[13px] text-muted">{r.line}</small></span>
                    {r.status && <span className="shrink-0"><StatusPill tone={toneOf(r.tone)}>{r.status}</StatusPill></span>}
                  </label>
                ))}
              </div>
              {(d.pager.previous || d.pager.next) && (
                <ListPages className="gap-2 border-t border-line px-4 py-2.5" size="text-[12px] leading-[1.4]" buttons="default" says="status"
                  words={[d.pager.from, " to ", d.pager.to, " of ", d.matching].map((x) => x.toLocaleString("en-US")).join("")}
                  previous={d.pager.previous && !q.isPlaceholderData ? () => setPage(d.pager.page - 1) : undefined} previousLabel={d.pager.previousLabel}
                  next={d.pager.next && !q.isPlaceholderData ? () => setPage(d.pager.page + 1) : undefined} nextLabel={d.pager.nextLabel} />
              )}
            </Card>
          )}
          {picked && <div className="flex flex-wrap items-center gap-3"><Button variant="primary" disabled={busy} onClick={() => void use(picked.value)}>{d.use.replace("{name}", () => picked.name)}</Button>
            <span className="text-caption text-muted">{d.note}</span></div>}
        </>
      ) : (
        <Card role={d.state === "wrong" ? "alert" : "status"} className={d.state === "wrong" ? "bg-warn-soft" : undefined}>
          <h2 className="font-medium">{d.heading}</h2><p className="mt-1 text-muted">{d.line}</p>
          {d.why && <p className="mt-2">{d.why}</p>}
          {d.details && d.details !== d.why && <div className="mt-1"><FoldedText title="Details" summary="text-caption text-muted"><pre className="mt-1 whitespace-pre-wrap font-mono text-[12.5px] [overflow-wrap:anywhere]">{d.details}</pre></FoldedText></div>}
          {d.buttons.length > 0 && <ButtonRow className="mt-3.5">{d.buttons.map(button)}</ButtonRow>}
        </Card>
      )}
      {d.state !== "list" && d.open && <FieldSteps plugin={plugin} source={d.open}>{null}</FieldSteps>}
      {wrong != null && <Problem error={wrong} />}
      {account && d.account.card && <AccountCard tool={plugin} card={d.account.card} example={d.example} onClose={() => setAccount(false)} />}
      {done && (
        <Sheet open onOpenChange={(o) => { if (!o) go(back); }} title={done.title} footer={<div className="flex justify-end"><Button variant="primary" onClick={() => go(back)}>{name ? `Open ${name} settings` : "Open the settings"}</Button></div>}>
          <div role="status" className="rounded-tile bg-ok-soft px-4 py-3"><b className="block font-semibold">{done.message}</b>{done.after}</div>
          {done.left && <p className="mt-3">{done.left}</p>}
          {done.note && <p className="mt-3 text-caption text-muted">{done.note}</p>}
        </Sheet>
      )}
    </div>
  );
}
