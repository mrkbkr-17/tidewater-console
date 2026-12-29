import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Loading, PageHead, Problem } from "@/components/blocks/page-head";
import { toolState, type CatalogTool } from "@/components/blocks/tool-catalog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CopyBox } from "@/components/ui/copy-box";
import { StatusPill } from "@/components/ui/status-pill";
import { ApiError } from "@/lib/api";
import { InstallTools, useToolInstall } from "@/pages/setup/install";
import { ComputerSaid, useInstalling } from "@/pages/setup/install/progress";
import { I } from "@/pages/setup/install/words";
import { useBefore, type BeforePage } from "./before";
import { BeforeInstall, HeroButton, HeroNote, HeroProgress } from "./BeforeInstall";
import { useLookAgain } from "./not-installed";
import { Acts, Fold, Lines, Section } from "./parts";
import { T } from "./words";

/** Installed, but the tool has not answered for this long: said, as it may need a look. */
const SILENT = 30_000;

/** It was here until just now: what stays of it, and what happens when Install is pressed. */
export interface Removed { says: ReactNode; onInstall: () => void }

/** A tool that is not installed: what it does and, for an admin, the button that installs it. The page becomes the tool's own once it is there.
 *  A tool that describes itself has the page in BeforeInstall.tsx, also right after it was removed. */
export function Missing({ tool, removed }: { tool: CatalogTool; removed?: Removed }) {
  const before = useBefore(tool.id);
  useLookAgain(["plugins", "catalog"]);
  const M = T.missing;
  if (tool.state === "refused") return <Page tool={tool} sub={M.refused}><Link className="text-accent underline" to="/services">{M.why}</Link></Page>;
  if (before.waiting) return <Loading what="the page" />;
  if (before.page) return <WithPage tool={tool} page={before.page} removed={removed} />;
  if (before.unread && !tool.page!.does.length) return <Unread tool={tool} again={() => void before.again()} asking={before.asking} />;
  // Not in this computer's package list: no button, and no command, as both would fail.
  if (tool.state === "coming") return <Page tool={tool} sub={M.sub}><Section title={M.install}><p>{M.notReady}</p></Section></Page>;
  return <ForAdmin tool={tool} />;
}

/** The frame of every state of this page: the tool's name, a line, and what it does. */
function Page({ tool, sub, children }: { tool: CatalogTool; sub: string; children?: ReactNode }) {
  return <div className="flex flex-col gap-5"><PageHead title={tool.page!.name} pills={false} sub={sub} /><div className="flex max-w-[700px] flex-col gap-4"><Does tool={tool} />{children}</div></div>;
}
/** What the tool does, when the list of tools says so. */
const Does = ({ tool }: { tool: CatalogTool }) => (tool.page!.does.length > 0 ? <Section title={T.missing.does}><Lines rows={tool.page!.does} /></Section> : null);
/** The command that installs it, to copy. */
const Command = ({ tool, before, after }: { tool: CatalogTool; before?: string; after?: string }) => (
  <>
    <p className="mb-3">{[before, T.missing.how, after].filter(Boolean).join(" ")}</p>
    <CopyBox text={`sudo apt install ${tool.apt}`} label={T.missing.install} wrap />
    <p role="status" className="mt-3.5 text-caption text-muted">{T.missing.waiting(tool.page!.name)}</p>
  </>
);

/** Where installing this one tool stands: under way here, in another window or from before a reload. */
function useThisInstall(tool: CatalogTool) {
  const { now, problem } = useToolInstall(true);
  const [pressed, setPressed] = useState(false);
  const its = now?.tools.find((t) => t.package === tool.apt), state = its?.state;
  const told = state === "waiting" || state === "installing" || state === "failed" || state === "installed";
  // From here the server knows of it. Without a press InstallTools must never be drawn for a tool that is only available: it starts by itself.
  useEffect(() => { if (told) setPressed(false); }, [told]);
  const [silent, setSilent] = useState(false);
  useEffect(() => {
    setSilent(false);
    if (state !== "installed") return;
    const wait = setTimeout(() => setSilent(true), SILENT);
    return () => clearTimeout(wait);
  }, [state]);
  return { now, problem, its, state, told, pressed, press: () => setPressed(true), silent, other: !!now?.running && !told };
}

/** Not confirmed in the first setup: the setup is where it goes on. */
function useRefused() {
  const go = useNavigate();
  return (e: unknown) => { if (e instanceof ApiError && e.why === "not_confirmed") go("/first-run"); };
}

/** The setup's own install page for this one tool, as soon as it is under way. */
function ForAdmin({ tool }: { tool: CatalogTool }) {
  const M = T.missing, name = tool.page!.name, onRefused = useRefused();
  const { now, problem, its, state, told, pressed, press, silent, other } = useThisInstall(tool);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (pressed) box.current?.querySelector("h1")?.focus(); }, [pressed]);

  if (now?.here && its && (told || pressed)) return (
    <div ref={box} className="flex max-w-[700px] flex-col gap-4">
      <InstallTools ids={[its.id]} alone lead={other ? `${M.other} ${M.next(name)}` : M.leave} onDone={() => {}} onRefused={onRefused} />
      {silent && <p role="status" className="text-muted">{M.starting}</p>}
      <Does tool={tool} />
    </div>
  );
  if (tool.state !== "available" || state === "installed") return <Page tool={tool} sub={M.starting} />;
  if (problem instanceof ApiError && problem.status === 403) return <Page tool={tool} sub={M.sub}><Section title={M.install}><p>{problem.message}</p></Section></Page>;
  if ((!now && !problem) || !tool.apt) return <Page tool={tool} sub={M.sub} />;
  if (!now?.here || !its) return <Page tool={tool} sub={M.sub}><Section title={M.byHand}><Command tool={tool} before={now && !now.here ? M.cannot : undefined} after={M.about} /></Section></Page>;
  return (
    <Page tool={tool} sub={M.sub}>
      <Section title={M.install}>
        <p>{M.about}</p>
        {other && <p role="status" className="mt-2 text-muted">{M.other}</p>}
        <Acts className="my-3.5"><Button variant="primary" onClick={press}>{M.button(name)}</Button></Acts>
        <Fold title={M.byHand}><div className="mt-2"><Command tool={tool} /></div></Fold>
      </Section>
    </Page>
  );
}

/** The package list was never read, so there is nothing to say about the tool yet. */
function Unread({ tool, again, asking }: { tool: CatalogTool; again: () => void; asking: boolean }) {
  const B = T.before;
  return (
    <div className="flex max-w-[1080px] flex-col gap-5">
      <PageHead title={tool.name} pills={false} extra={<StatusPill tone="muted">{B.pills.not}</StatusPill>} />
      <Section className="border-l-4 border-l-warn"><h2 className="text-base font-semibold">{B.unread}</h2><p className="mb-3.5 mt-1">{B.unreadText}</p>
        <Button variant="primary" disabled={asking} aria-busy={asking || undefined} onClick={again}>{B.retry}</Button></Section>
    </div>
  );
}

/** The page of a tool that describes itself: not installed, or removed just now. */
function WithPage({ tool, page, removed }: { tool: CatalogTool; page: BeforePage; removed?: Removed }) {
  const M = T.missing, B = T.before;
  const { now, problem, its, state, told, pressed, press, silent, other } = useThisInstall(tool);
  if (now?.here && its && (told || pressed)) return <Under id={its.id} page={page} note={silent ? M.starting : other ? `${M.other} ${M.next(tool.page!.name)}` : B.leave} />;
  const top = removed && <Card role="status" className="border-l-4 border-l-ok">{removed.says}</Card>;
  const plain = (says?: string, after?: ReactNode, pill: string = B.pills.not) => <BeforeInstall page={page} pill={pill} top={top} act={says && <HeroNote>{says}</HeroNote>} after={after} />;
  if (tool.state === "coming") return plain(M.notReady, undefined, toolState("coming")[1]);   // the word it has in the list on Home
  // The list of tools sees a little later that it was removed; until then this computer's own answer counts.
  if (state === "installed" || (tool.state !== "available" && !removed)) return <BeforeInstall page={page} pill={B.pills.is} good act={<HeroNote>{M.starting}</HeroNote>} />;
  if (problem instanceof ApiError && problem.status === 403) return plain(problem.message);
  if ((!now && !problem) || !tool.apt) return plain();
  if (!now?.here || !its) return plain(undefined, <Section title={M.byHand}><Command tool={tool} before={now && !now.here ? M.cannot : undefined} after={M.about} /></Section>);
  const install = () => { press(); removed?.onInstall(); };
  const words = removed ? B.again : B.install(page.name);
  return <BeforeInstall page={page} pill={B.pills.not} top={top} act={<><HeroButton onClick={install}>{words}</HeroButton><HeroNote>{other ? M.other : B.hint}</HeroNote></>}
    end={<Button variant="primary" onClick={install}>{words}</Button>} />;
}

/** While it is installed. It starts by itself, so it is drawn only after a press or when the server says it is under way. */
function Under({ id, page, note }: { id: string; page: BeforePage; note: string }) {
  const B = T.before;
  const go = useInstalling([id], { alone: true, onRefused: useRefused() });
  useEffect(() => { window.scrollTo?.(0, 0); }, []);
  if (go.kind !== "failed") return <BeforeInstall page={page} pill={B.pills.now} act={<HeroProgress title={B.pills.now} note={note} />} />;
  return (
    <BeforeInstall page={page} pill={B.pills.not} top={
      <Card role="alert" className="border-l-4 border-l-crit"><h2 className="text-base font-semibold">{I.failed.title(go.not.map((t) => t.name))}</h2>
        {go.wrongs.map((w) => <div key={w.line} className="mt-2 flex flex-col gap-2"><p>{w.line}</p>{w.said && <ComputerSaid said={w.said} />}</div>)}
        {go.refused != null && <Problem error={go.refused} />}
        <Acts className="mt-3.5"><Button variant="primary" onClick={go.again}>{I.failed.again}</Button></Acts></Card>} />
  );
}
