import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Loading, PageHead, Problem } from "@/components/blocks/page-head";
import { useCatalog } from "@/components/blocks/tool-catalog";
import { Button } from "@/components/ui/button";
import { FoldedText } from "@/components/ui/folded";
import { StatusPill } from "@/components/ui/status-pill";
import { usePlugins } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { toolPath } from "@/lib/tool-page";
import { programOf } from "@/lib/tool-program";
import { InstallTools } from "@/pages/setup/install/InstallTools";
import { useToolInstall } from "@/pages/setup/install/state";
import { useBefore } from "@/pages/tool-page/before";
import { Missing, useLookAgain } from "@/pages/tool-page/not-installed";
import { Acts, Lines, Section } from "@/pages/tool-page/parts";
import { useRemove, type Leaving } from "./state";
import { R } from "./words";

/** How long a tool may still be there, with nothing running, before the page says it wasn't removed: the console reads its folder now and then. */
export const SETTLES_MS = 20_000;

/** A tool's page while the tool is removed, and after it: removed, with the way to install it again, or not removed, and why.
 *  otherwise: the page as it is without all this, for an address opened again long after. */
export function Removal({ plugin, leaving: l, otherwise }: { plugin: string; leaving: Leaving; otherwise: ReactNode }) {
  const qc = useQueryClient();
  const go = useNavigate();
  const me = useMe().data;
  const listed = useCatalog(me).data?.tools.find((t) => t.id === l.id);
  const { busy, remove } = useRemove(plugin);
  const plugins = usePlugins(me).data?.plugins;
  const own = useBefore(l.id).page;
  const program = programOf({ id: plugin, name: l.full });
  const [opened] = useState(() => Date.now());
  const [pressed, setPressed] = useState(false);
  const [watch, setWatch] = useState(true);
  const { now, at, problem } = useToolInstall(watch);
  const t = now?.tools.find((x) => x.id === l.id);
  const recent = opened < l.at + SETTLES_MS;
  const phase = !now ? "loading" : pressed ? "install" : !t ? "otherwise"
    : l.again ? (t.state === "waiting" || t.state === "installing" ? "install" : "otherwise")
    : now.running && (t.state === "waiting" || t.state === "removing") ? "removing"
    : t.state === "available" ? "gone" : t.state === "failed" ? "failed" : t.state === "installing" ? "otherwise"
    : t.notRemoved || (l.no && recent) ? "failed" : !recent ? "otherwise" : at >= l.at + SETTLES_MS ? "failed" : "removing";
  useEffect(() => { setWatch(phase === "loading" || phase === "removing"); }, [phase]);
  // The menu, Home and the settings follow. The console sees a little later that the tool is gone.
  const gone = phase === "gone";
  useLookAgain(["plugins", "catalog", "tool-states", "settings-aws-tools"], { on: gone, now: true });
  const open = () => {
    for (const k of ["plugins", "catalog", "tool-states"]) void qc.invalidateQueries({ queryKey: [k], exact: true });
    go(toolPath(plugin), { replace: true, state: null });
  };
  // A tool that describes itself shows on its own page how it goes, and leaves it once the tool answers.
  const isBack = !!own && phase === "install" && t?.state === "installed" && !!plugins?.some((p) => p.id === plugin);
  useEffect(() => { if (isBack) open(); }, [isBack]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (phase === "loading") return problem ? <Problem error={problem} /> : <Loading what="the page" />;
  if (phase === "otherwise") return otherwise;
  const install = () => { setPressed(true); go(toolPath(plugin), { replace: true, state: { leaving: { ...l, no: undefined, again: true } } }); };
  const says = <><b className="font-semibold">{R.gone(program)}</b> {l.kept ? R.goneText : R.goneOff}</>;
  if (own && listed && (gone || phase === "install")) return <Suspense fallback={<Loading what="the page" />}><Missing tool={listed} removed={{ says, onInstall: install }} /></Suspense>;
  if (phase === "install") return <InstallTools ids={[l.id]} onDone={open} inAws next={R.open(l.full)} again={l.kept ? { title: R.back(program), lead: R.backText } : undefined} />;
  const why = t!.notRemoved ?? (t!.state === "failed" ? { reason: t!.reason, detail: t!.detail } : null);
  return (
    <div className="flex flex-col gap-5">
      <PageHead title={l.full} pills={false} sub={gone ? R.notInstalled : R.installed} />
      <div className="flex max-w-[700px] flex-col gap-4">
        {phase === "removing" && <Section title={R.card}>
          <div role="status" className="flex items-center gap-3"><b className="min-w-0 flex-1 font-semibold">{program}</b>
            <Loader2 aria-hidden className="size-4 shrink-0 animate-spin text-accent motion-reduce:hidden" /><StatusPill tone="muted">{R.removing}</StatusPill></div>
        </Section>}
        {gone && <>
          <div role="status" className="rounded-tile bg-ok-soft px-4 py-3">{says}</div>
          <Section title={R.again}><p>{l.kept ? R.againText : R.againOff}</p><Acts className="mt-3.5"><Button onClick={install}>{R.install(program)}</Button></Acts></Section>
        </>}
        {phase === "failed" && <Section>
          <h2 className="font-medium">{R.failed(program)}</h2>
          <p role="alert" className="mt-2">{why ? (why.reason === "busy" ? R.busy : why.detail ? R.otherSaid : R.other) : l.no ?? R.other}</p>
          {why?.detail && <div className="mt-2"><FoldedText title={R.said} summary="text-accent">
            <pre tabIndex={0} dir="ltr" className="mt-2 max-h-[30vh] overflow-auto whitespace-pre-wrap rounded-tile bg-panel-2 p-3 font-mono text-[12px] [overflow-wrap:anywhere]">{why.detail}</pre></FoldedText></div>}
          <Acts className="mt-3.5"><Button variant="primary" disabled={busy} onClick={() => remove(l, true)}>{R.retry}</Button></Acts>
        </Section>}
        {problem != null && <Problem error={problem} />}
        {!!listed?.page?.does.length && <Section title={R.does}><Lines rows={listed.page.does} /></Section>}
      </div>
    </div>
  );
}
