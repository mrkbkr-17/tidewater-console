import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { Spark } from "@/components/blocks/charts";
import { MiniStat } from "@/components/blocks/dashboard";
import { NoData, NoValue } from "@/components/blocks/no-data";
import { notOn } from "@/components/blocks/plugin-kit";
import { because, type Again, CardFailed, CardLeftOut, leftOutOf, useSlow } from "@/components/blocks/tool-read";
import { AccountNumber } from "@/components/ui/account-number";
import { Card } from "@/components/ui/card";
import { BigNumber, Said } from "@/components/ui/said";
import { StatusPill } from "@/components/ui/status-pill";
import { cantShow, UPDATE_MAY_HELP } from "@/lib/cant-show";
import { longNumber, veryLong } from "@/lib/format";
import { fmt, noReading } from "@/lib/numbers";
import { NOT_SET_UP, tabPath, TONE, type NowLine, type PageCard, type PageDoc, type PageHero, type PluginInfo, type PluginTone } from "@/lib/plugins";
import { readings } from "@/lib/scale";
import { cn } from "@/lib/utils";
import { toolIcon } from "@/shell/nav";
import { OFF_FOR_NOW, W as AWS } from "../aws-connection";
import type { SetupLeft } from "../first-run/state";
import { FinishSetup } from "./NeedsCard";

// One tool's card on Home: its icon, name and status, one big number, its trend and two small figures. The
// other figures stand on the tool's own page.

const WORD: Record<PluginTone, string> = { ok: "Healthy", attention: "Needs a look", broken: "Broken", idle: "Idle" };

/** The pill on a tool's card: its color and word. "Healthy" only when the tool said so itself (its page's number or its Now line). Not connected, off, not read
 *  yet and never said each have their own word, for whoever looks: only the console team gets Now lines and setup steps, the marks on the page are for all.
 *  None (undefined) for a tool with neither an overview nor a Now line, as Catalog: it never says how it is. */
function toolPill({ plugin, tab, doc, now, nowReading, failed, setup, paused, tone }: { plugin: PluginInfo; tab?: { key: string }; doc?: PageDoc; now?: NowLine; nowReading?: boolean;
  failed?: unknown; setup?: SetupLeft; paused?: boolean; /** What its page's number says. */ tone?: PluginTone }): { tone: PluginTone; word: string } | undefined {
  const said = tone || now?.tone;
  const off = paused || !!doc?.off_for_now, bad = said === "broken" || said === "attention";
  const unset = !!now?.setup_step || (!bad && (!!setup?.aws || (!!doc && notOn(doc)))) || (!said && !!setup);
  if (!plugin.answering) return { tone: off || now?.setup_step ? "idle" : said || "attention", word: "Not answering" };
  if (off) return { tone: "idle", word: OFF_FOR_NOW };
  if (unset) return { tone: "idle", word: NOT_SET_UP };
  if (said) return { tone: said, word: WORD[said] };
  if (nowReading || (tab && !doc && !failed)) return { tone: "idle", word: "Loading…" };
  return tab ? { tone: "idle", word: failed ? "Could not be read" : "Not known" } : undefined;
}

/** Asking a tool for its overview again, from its card. */
interface Asks { again: Again; asking: boolean; /** This tool's own setup step still to do. */ setup?: SetupLeft; /** Off for now: it sends nothing to AWS. */ paused?: boolean; /** The Now lines have not been read yet. */ nowReading?: boolean;  /** The AWS account it is connected to, only when that is not the one at the top of Home. */ account?: string }

/** What a tool's card says when it has no numbers to draw: still loading, could not be read (and why), or none. */
function NoNumbers({ tab, failed, line, label, again, asking }: { tab?: { key: string }; failed?: unknown; line?: string; label: string } & Asks) {
  const slow = useSlow();
  if (failed) {
    return (
      <CardFailed what={label} again={again} asking={asking}>
        <p className="text-caption text-muted" data-testid="numbers-failed">Its numbers could not be read just now.{because(failed)}</p>
      </CardFailed>
    );
  }
  if (!tab && !line) return null;   // a tool with neither an overview nor a Now line, as Catalog: its name and Open say enough
  return <p className="text-caption text-muted" role={tab ? "status" : undefined}>{tab ? (slow ? "It is slow to answer. Still waiting for its numbers." : "Loading its numbers…") : line}</p>;
}

/** A tool's overview that was read and holds nothing Home can draw: it has none yet, or sent them in a shape this console cannot draw. */
const NoOverview = ({ label, left }: { label: string; left?: number }) => (left
  ? <NoData className="py-0" why={cantShow(`The numbers of ${label}`)} next={UPDATE_MAY_HELP} />
  : <NoData className="py-0" why={`${label} has no numbers to show yet.`} next="They show here by themselves once it has some. Open goes to its own pages." />
);

/** The parts of a tool's overview its Home card draws from. What the rest of that page lost is said on the page itself. */
const CARD_PARTS = ["cards", "hero", "charts"];

/** The page's one number: its hero, else its first card (as on older tools). */
export function heroOf(doc?: PageDoc): (PageHero & { context?: string }) | undefined {
  if (doc?.hero) return doc.hero;
  const c: PageCard | undefined = doc?.cards?.[0];
  return c && { label: c.label, value: c.value, unit: c.unit, of: c.of, tone: c.tone, series: c.series, context: c.context };
}

/** One tool's card. Every number is the tool's own. */
export function ToolCard({ plugin, tab, doc, now, failed, again, asking, setup, paused, nowReading, account }: { plugin: PluginInfo; tab?: { key: string }; doc?: PageDoc; now?: NowLine; failed?: unknown } & Asks) {
  // A page with no cards but a hero, or a tool that named the page for Home (manifest home.lead): the hero's number, then its tiles.
  const hero = !doc?.cards?.length || plugin.home?.lead ? doc?.hero : undefined;
  const cards: PageCard[] = hero
    ? [{ label: hero.label, value: hero.value, unit: hero.unit, of: hero.of, tone: hero.tone, series: hero.series, context: hero.window } as PageCard, ...(hero.tiles || [])]
    : doc?.cards || [];
  const line = now?.line || hero?.line;
  const [big, ...rest] = cards;
  const pill = toolPill({ plugin, tab, doc, now, nowReading, failed, setup, paused, tone: hero?.tone });
  const ink = pill?.tone === "broken" ? "crit" : pill?.tone === "attention" ? "warn" : "accent";
  // The number's own run, else the first line of the page's first chart, under that chart's name.
  const chart = doc?.charts?.[0], drawn = chart?.series?.[0]?.points.map((p) => p[1]);
  const trend = big?.series && readings(big.series) > 1 ? { data: big.series, label: `${big.label} trend`, name: "" }
    : chart && drawn && readings(drawn) > 1 ? { data: drawn, label: `${chart.title} trend`, name: chart.title } : undefined;
  const label = plugin.section?.label || plugin.name;
  const left = leftOutOf(doc, CARD_PARTS);
  const Icon = toolIcon(plugin.id);
  return (
    <Card className="flex h-full flex-col gap-2.5 px-[17px] py-[15px]" aria-label={label}>
      <div className="flex flex-wrap items-center gap-2">
        <Icon className="size-4 shrink-0" aria-hidden />
        <h2 className="min-w-0 font-semibold [overflow-wrap:anywhere]">{label}</h2>
        {pill && <span className="ms-auto"><StatusPill tone={TONE[pill.tone]}>{pill.word}</StatusPill></span>}
      </div>
      {!doc ? (
        <NoNumbers tab={tab} failed={failed} line={now?.line} label={label} again={again} asking={asking} />
      ) : !big && !line && !trend ? <NoOverview label={label} left={left} /> : (<>
        {big && (
          <div className="num-room">
            <div className={cn("hero-num readout text-[36px] leading-none tabular-nums", longNumber(fmt(big.value)) && "long-num text-[28px]", veryLong(fmt(big.value)) && "!text-[20px]")}>
              <BigNumber value={big.value} />{big.unit && !noReading(big.value) && <span className="num-unit ms-1.5 font-mono text-[14px] text-muted">{big.unit}</span>}
              {big.of !== undefined && <span className="ms-1.5 font-mono text-[14px] text-muted">of {fmt(big.of)}</span>}
            </div>
            <div className="mt-1 text-[13px] text-muted">{big.label}{big.context ? ` · ${big.context}` : ""}</div>
            {fmt(big.value) === "—" && !big.context && !line && <NoValue className="mt-1 block" />}
          </div>
        )}
        {line && <p className="text-[13px]"><Said text={line} /></p>}
        {trend && <div>{trend.name && <p className="text-[11.5px] text-muted">{trend.name}</p>}<Spark data={trend.data} tone={ink} label={trend.label} /></div>}
        {rest.length > 0 && <div className="mini-grid grid grid-cols-2 gap-2">{rest.slice(0, 2).map((c, i) => <MiniStat key={i} c={c} />)}</div>}
        <CardLeftOut n={left} />
      </>)}
      {account && <div data-testid="card-account"><p className="text-[13px] text-muted">{AWS.account}</p><AccountNumber number={account} size="own" /></div>}
      {setup && <FinishSetup left={setup} first={false} />}
      <Link to={tabPath(plugin.id, tab?.key || plugin.tabs[0]?.key || "")} className="touch-44 mt-auto inline-flex max-w-full items-center gap-1 self-start text-[13.5px] font-medium text-accent">
        <span className="min-w-0 [overflow-wrap:anywhere]">Open {label}</span> <ArrowRight className="rtl:-scale-x-100 size-3.5 shrink-0" aria-hidden />
      </Link>
    </Card>
  );
}
