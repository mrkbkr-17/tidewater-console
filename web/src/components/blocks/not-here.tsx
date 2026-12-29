import { Link } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { FoldedText } from "@/components/ui/folded";
import { refusedTool, tabPath, waitingTools, type PluginInfo, type PluginList } from "@/lib/plugins";
import { OPERATE_PLACE } from "@/lib/menu-places";
import { programOf } from "@/lib/tool-program";

// A tool's address while the tool is not in the menu. While a tool has not answered since the console started, the page says that it
// is waiting, not that the tool may be gone, and opens by itself: the tool list is read again every 10 seconds meanwhile.

/** What is known of a tool that is not in the list: still waited for (by name for the team, else maybe), or not here. */
export function notHere(list: PluginList | undefined, plugin: string): { waiting: boolean; title: string; line: string } {
  const reg = waitingTools(list).find((r) => r.id === plugin);
  if (reg) {
    return { waiting: true, title: `${programOf(reg)} has not answered yet`,
      line: "It may still be starting. This page opens by itself once it answers." };
  }
  // Only the team's list names the tools; anyone else is told how things may stand, never which tools there are.
  if (!list?.registered && list?.waiting) {
    return { waiting: true, title: "Not here yet",
      line: "A tool has not answered yet and may still be starting. If this page is one of its pages, it opens by itself once the tool answers. If not, it was removed." };
  }
  return { waiting: false, title: "Not here", line: "" };
}

const listOfWords = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** The ways on from a page that is not there: the tool's own first page, Services (the team's) and always Home. */
export function WaysOn({ tool, services }: { tool?: PluginInfo; services?: boolean }) {
  const look = "touch-44 inline-flex items-center text-accent hover:underline";
  const first = tool?.tabs?.[0];
  return (
    <nav className="mt-3 flex flex-wrap gap-x-5 gap-y-1" aria-label="Ways on">
      {tool && first && <Link className={look} to={tabPath(tool.id, first.key)}>Go to {tool.name}</Link>}
      {services && <Link className={look} to="/services">See every tool</Link>}
      <a className={look} href="/app/">Go home</a>
    </nav>
  );
}

/** The contract words, for whoever makes the tool: folded, since the line above says it plainly. */
export function FitDetails({ reasons }: { reasons: string[] }) {
  return (
    <div className="text-caption text-muted"><FoldedText title="Details">
      <ul className="list-disc ps-5">{reasons.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </FoldedText></div>
  );
}

/** For a page of one tool, when that tool is not in the list and nobody waits for it. */
export const NOT_PLUGGED_IN = "This tool is not plugged in just now (it may have been removed).";

/** `gone`: the words when no tool is being waited for. `tool`: the tool, when it is here and only its page is not. */
export function NotHere({ list, plugin, gone, tool }: { list?: PluginList; plugin: string; gone: string; tool?: PluginInfo }) {
  const { waiting, title, line } = notHere(list, plugin);
  // Registered, but refused: often a tool updated past this console. It is there, so nothing here says that it was removed.
  const refused = refusedTool(list, plugin);
  if (refused?.fit) {
    return (
      <Card data-testid="tool-refused">
        <h1 className="page-title text-title">{programOf(refused)} does not fit this console</h1>
        <p className="mt-2">{refused.fit.line}</p>
        <p className="mt-2">{refused.fit.next}</p>
        <p className="mt-2 text-muted">The rest of the console works meanwhile.</p>
        {listOfWords(refused.reasons).length > 0 && <div className="mt-2"><FitDetails reasons={listOfWords(refused.reasons)} /></div>}
        <WaysOn services />
      </Card>
    );
  }
  if (refused) {
    return (
      <Card data-testid="tool-refused">
        <h1 className="page-title text-title">{programOf(refused)} does not fit this console</h1>
        <p className="mt-2 text-muted">It is installed, but the console cannot use this version of it. The rest of the console works meanwhile.</p>
        {listOfWords(refused.reasons).length > 0 && <ul className="mt-2 list-disc ps-5 text-caption text-muted">{listOfWords(refused.reasons).slice(0, 3).map((x, i) => <li key={i}>{x}</li>)}</ul>}
        <p className="mt-2 text-muted"><Link className="text-accent" to="/services">{OPERATE_PLACE}</Link> has every reason, and Settings &gt; Updates says whether a newer console is out.</p>
      </Card>
    );
  }
  return (
    <Card role={waiting ? "status" : undefined} data-testid={waiting ? "tool-waiting" : undefined}>
      <h1 className="page-title text-title">{title}</h1>
      <p className="mt-2 text-muted">{waiting ? line : gone}</p>
      {waiting && <p className="mt-2 text-muted">The rest of the console works meanwhile.{list?.registered && <> <Link className="text-accent" to="/services">{OPERATE_PLACE}</Link> says what is wrong if it stays quiet.</>}</p>}
      <WaysOn tool={tool} services={!waiting && !!list?.registered} />
    </Card>
  );
}
