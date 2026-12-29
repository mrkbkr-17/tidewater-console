import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { useNeedsCount } from "@/components/blocks/needs-count";
import { useNowTone } from "@/components/blocks/status-box";
import { usePaused } from "@/pages/aws-connection";
import { Said } from "@/components/ui/said";
import { Time } from "@/components/ui/time";
import { fmt } from "@/lib/numbers";
import { useMe } from "@/lib/queries";
import { usePluginAgents, usePluginNeeds, type Action, type PageHeadPills } from "@/lib/plugins";
import { cn } from "@/lib/utils";
import { useWakes } from "@/lib/wake";
import { useSetupLeft } from "@/pages/first-run/state";
import { W } from "@/pages/first-run/words";
import { leftAt } from "@/pages/setup/order/later";

// The page header's two pills (the console's look):
// "N need you" (the same number as Home's Needs you feed and the menu badge: one count everywhere) and "Live"
// with the time the console last heard from its server. Red only when something is broken (the Now box's
// worst state), amber when something waits or wants a look, green when all is well: never green beside a thing that needs a look. Never colour alone: each pill has words.

/** Said in place of "Nothing needs you" and "All clear" when no question waits but something is amber. */
export const LOOK = "Something needs a look";

const pill = "touch-44 inline-flex h-[28px] items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[12.5px]";

/** `look`: something on this page needs a look (a health check, a tool's card) that the pill does not read itself.
 *  `open`: on a tool's page the count opens what it counts in a pop-up card there; elsewhere it goes to Home's feed. */
export function NeedsPill({ look: here, open }: { look?: boolean; open?: () => void } = {}) {
  const me = useMe();
  const now = useNowTone(me.data);
  const paused = usePaused();   // a tool that is off for now needs no look
  const needs = usePluginNeeds(me.data);
  const agents = usePluginAgents(me.data);
  const setups = useSetupLeft(me.data);
  const { pathname } = useLocation();
  // On a tool's own pages the way back is that tool's setup; elsewhere the one that waits, or Home's list when several do.
  const setup = setups.find((s) => pathname.startsWith(`/p/${encodeURIComponent(s.tool)}/`)) ?? (setups.length === 1 ? setups[0] : undefined);
  const toSetup = setup ? leftAt(setup.tool, setup.step) : "/#needs-you";
  const { total: n, own, reading } = useNeedsCount();
  if (!needs.data || (reading && !n)) return null;
  const broken = now.broken.length > 0;
  const left = !n && !broken && setups.length > 0;   // nothing asked, but setup is not finished: the pill is the way back to it
  const look = !n && !broken && !left && (here || now.look || (agents.data?.rows || []).some((r) => !paused.has(r.plugin) && (r.tone === "attention" || r.tone === "broken")));
  const amber = n || left || look;
  const dot = broken ? "bg-crit" : amber ? "bg-warn" : "bg-ok";
  const ownNeeds = own.length > 0;   // a tool page's card lists what tools ask, not what the console adds: with one of those, the pill goes to Home
  if (n && open && !ownNeeds) {
    return (
      <button type="button" onClick={open} data-testid="needs-pill" data-tone={broken ? "crit" : "warn"} title={n === 1 ? "Open it" : "Open the list"}
        className={cn(pill, "hover:bg-panel-2/60", broken ? "border-crit/50 text-crit" : "border-line-2 text-fg")}>
        <span aria-hidden className={cn("size-[7px] shrink-0 rounded-full", dot)} />
        <span><span className="font-mono tabular-nums">{n}</span> need{n === 1 ? "s" : ""} you</span>
      </button>
    );
  }
  return (
    <Link to={left ? toSetup : (broken && !n) || (look && now.look) ? "/#now" : look ? "/#checks" : "/"} data-testid="needs-pill" data-tone={broken ? "crit" : amber ? "warn" : "ok"}
      title={broken ? "Something is broken: see Now on Home" : left ? W.left.head : look ? "Something needs a look: see the cards on Home" : "Your Needs you feed on Home"}
      className={cn(pill, "hover:bg-panel-2/60", broken ? "border-crit/50 text-crit" : "border-line-2 text-fg")}>
      <span aria-hidden className={cn("size-[7px] shrink-0 rounded-full", dot)} />
      {n ? <span><span className="font-mono tabular-nums">{n}</span> need{n === 1 ? "s" : ""} you</span> : <span>{broken ? "Something is broken" : left ? W.left.go : look ? LOOK : "Nothing needs you"}</span>}
    </Link>
  );
}

/** Who is signed in is read every minute while the page is in sight: an answer older than this is not live. */
const LIVE_FOR = 150_000;

/** "Live" with the time the console last heard from its server, "As of" when that is a while ago, "Offline" when the server cannot be reached. */
export function LivePill() {
  const home = useMe();
  useWakes();
  if (!home.data && !home.isError) return null;
  // Also when an earlier answer is still on the page: "Live" over a dropped line would not be true.
  const offline = home.isError;
  // Back from a sleep: until the first answer the page shows what was there before.
  const old = !offline && Date.now() - home.dataUpdatedAt > LIVE_FOR;
  return (
    <span data-testid="live-pill" className={cn(pill, "border-line-2 text-muted")}
      title={offline ? "The console could not reach its server" : old ? "What this page shows is from then; it is being read again" : "The console refreshes this page by itself"}>
      <span aria-hidden className={cn("size-[7px] shrink-0 rounded-full", offline || old ? "bg-faint" : "live-dot")} />
      {offline ? "Offline" : old ? <>As of <Time at={home.dataUpdatedAt} className="font-mono tabular-nums" /></> : <>Live <Time at={home.dataUpdatedAt} look="clock" className="font-mono tabular-nums" /></>}
    </span>
  );
}

/** Both pills, for the right side of a page header. */
export function HeaderPills({ look, openNeeds, listed }: { look?: boolean; openNeeds?: () => void; /** The page shows the list itself, so the count is left out here. */ listed?: boolean } = {}) {
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="header-pills">
      {!listed && <NeedsPill look={look} open={openNeeds} />}
      <LivePill />
    </div>
  );
}

/** A plug-in page's own pills (contract section 4, "Dashboard board"): this page's own needs count (the
 *  tool's decisions, not the console total) and a freshness pill in words ("Sizes as of this morning · checks
 *  live"), amber when the tool says its numbers are old, with the page's Refresh button beside it (refresh.tsx). `openNeeds` opens
 *  the tool's Needs you items; without it (the tool lists none: what it counts is on this page) the count is plain words. */
export function OwnPills({ head, run, refresh, look = 0, openNeeds, listed }: { /** The page shows the list itself, so the count is left out here. */ listed?: boolean; head: PageHeadPills; run?: (a: Action) => void; refresh?: ReactNode; /** How many of this page's health checks need a look. */ look?: number; openNeeds?: () => void }) {
  const n = head.needs === undefined ? undefined : Math.max(0, head.needs);   // fewer than none is none
  const fresh = head.fresh;
  // The page's check pill (layout D): "1 bucket off the recipe" in amber, or "All match the recipe" in green;
  // with an action, a tap starts that plan (plan, confirm, apply: nothing changes on the tap).
  // Beside the list itself a count is a second, other number ("6 things need a look" over a list of 8): left out there. One with an action stays, as its button is nowhere else.
  const check = listed && !head.check?.action ? undefined : head.check;
  const checkWarn = check?.tone === "attention" || check?.tone === "broken";
  // Nothing was looked at ("Columns not checked"): neither well nor a warning. Without a tone it is green.
  const checkTone = checkWarn ? "warn" : check?.tone === "idle" ? "idle" : "ok";
  // No question waits, but the page itself shows something amber: the pill says that, with the Health checks card's own count.
  const lookWords = n ? "" : look ? `${fmt(look)} ${look === 1 ? "needs" : "need"} a look` : checkWarn ? LOOK : "";
  const amberNeeds = !!n || !!lookWords;
  const checkCls = cn(pill, { warn: "border-warn/40 bg-warn-soft text-warn", idle: "border-line-2 text-muted", ok: "border-ok/30 bg-ok-soft text-ok" }[checkTone]);
  const checkBody = check && (
    <>
      <span aria-hidden className={cn("size-[7px] shrink-0 rounded-full", { warn: "bg-warn", idle: "bg-faint", ok: "bg-ok" }[checkTone])} />
      <Said text={check.text} />
    </>
  );
  const amber = fresh?.tone === "attention" || fresh?.tone === "broken";
  const needsCls = cn(pill, amberNeeds ? "border-warn/40 bg-warn-soft text-warn" : "border-ok/30 bg-ok-soft text-ok");
  const needsBody = (
    <>
      <span aria-hidden className={cn("size-[7px] shrink-0 rounded-full", amberNeeds ? "bg-warn" : "bg-ok")} />
      {n ? <span><span className="font-mono tabular-nums">{fmt(n)}</span> need{n === 1 ? "s" : ""} you</span> : <span>{lookWords || "Nothing needs you"}</span>}
    </>
  );
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="own-pills">
      {check && (check.action && run ? (
        <button type="button" data-testid="check-pill" data-tone={checkTone} title={check.details}
          className={cn(checkCls, "hover:brightness-110")} onClick={() => run(check.action!)}>{checkBody}</button>
      ) : (
        <span data-testid="check-pill" data-tone={checkTone} title={check.details} className={checkCls}>{checkBody}</span>
      ))}
      {!listed && typeof n === "number" && (n && openNeeds ? (
        <button type="button" data-testid="own-needs" data-tone="warn" title={n === 1 ? "Open it" : "Open the list"}
          className={cn(needsCls, "hover:brightness-110")} onClick={openNeeds}>{needsBody}</button>
      ) : <span data-testid="own-needs" data-tone={amberNeeds ? "warn" : "ok"} className={needsCls}>{needsBody}</span>)}
      {fresh && (
        <span data-testid="fresh-pill" data-tone={amber ? "warn" : "ok"} title={fresh.details}
          className={cn(pill, amber ? "border-warn/40 bg-warn-soft text-warn" : "border-line-2 text-muted")}>
          <span aria-hidden className={cn("size-[7px] shrink-0 rounded-full", amber ? "bg-warn" : "bg-ok")} />
          <Said text={fresh.text} />
        </span>
      )}
      {refresh}
    </div>
  );
}
