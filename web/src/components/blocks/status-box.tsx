import { Link } from "react-router-dom";
import { OPERATE_PLACE } from "@/lib/menu-places";
import { fmt } from "@/lib/numbers";
import { isTeam } from "@/lib/queries";
import { Said } from "@/components/ui/said";
import { Time } from "@/components/ui/time";
import type { Me } from "@/lib/types";
import { useUpdates } from "@/lib/updates";
import { because, CardFailed, CardWaiting, useFailure } from "@/components/blocks/tool-read";
import { OFF_FOR_NOW, usePaused } from "@/pages/aws-connection";
import { NOT_SET_UP, tabPath, toolCount, usePluginNow, usePlugins, type NowLine } from "@/lib/plugins";

/** The lines of the tools that are broken: the one answer to "is something broken", for the dots, the header's pill and Home. */
export const brokenLines = (lines: NowLine[] = []) => lines.filter((l) => l.tone === "broken");

/** Worst state across the box, for the dot on the top bar's Now button: crit only when something is broken. */
export function worstTone(lines: NowLine[] = []): "ok" | "warn" | "crit" {
  if (brokenLines(lines).length) return "crit";
  if (lines.some((l) => l.tone === "attention")) return "warn";
  return "ok";
}

/** A tool that waits for its setup says so first; its own line may already begin with those words. */
const nowLine = (l: NowLine) => (!l.setup_step || l.line.toLowerCase().startsWith(NOT_SET_UP.toLowerCase()) ? l.line : `${NOT_SET_UP}. ${l.line}`.trim());

function Row({ label, children, to }: { label: string; children: React.ReactNode; to?: string }) {
  const body = (
    <div className="flex items-baseline justify-between gap-3 py-1.5 [@media(pointer:coarse)]:py-3">
      <span className="text-caption text-muted">{label}</span>
      <span className="min-w-0 text-end text-[13px]">{children}</span>
    </div>
  );
  return to ? <Link to={to} className="touch-44 -mx-2 block rounded-[8px] px-2 hover:bg-panel-2/60">{body}</Link> : body;
}

/**
 * "Now": what the plugged-in tools are doing, the same box on Home and behind the top bar's Now button on every page.
 * One line per tool that reports one (its /v1/status).
 */
export function StatusBox({ me, className = "" }: { me?: Me; className?: string }) {
  const now = usePluginNow(me);
  const plugged = usePlugins(me);
  const list = plugged.data;
  // Kept while it is asked again, or the reason would go back to "Loading" every 30 seconds.
  const failure = useFailure("now", now);
  const listFailure = useFailure("list", plugged);
  const updates = useUpdates(me).data;
  const offer = updates?.offer;
  const paused = usePaused();
  const lines = now.data?.lines || [];
  const plugins = list?.plugins || [];
  const regs = list?.registered || [];
  const down = regs.filter((r) => r.state !== "ok").length;
  return (
    <section aria-label="Now" className={`rounded-card border border-line bg-panel p-4 shadow-[var(--shadow)] ${className}`}>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-[12px] font-semibold uppercase tracking-[0.06em] text-muted">Now</h2>
        <span className="inline-flex items-center gap-1.5 text-caption text-muted"><span className="live-dot" aria-hidden />every 30 s</span>
      </div>
      {!now.data && !failure ? <CardWaiting what="what's running" /> : (
        <div className="divide-y divide-line border-t border-line">
          <Row label="Tools" to="/services">
            {/* Not read is not "0 plugged in". */}
            {!list ? <span className="text-muted">{listFailure ? "Could not be read" : "Loading…"}</span> : <>
              <span className="font-mono">{toolCount(list)?.ok ?? 0}</span> plugged in
              {down > 0 && <span className="text-warn"> · {down} need a look</span>}
            </>}
          </Row>
          {/* Quiet: a line only when a newer set is out; it never turns the Now dot amber. A security fix stands in Needs you, so here only what is in use. */}
          {offer?.security && updates?.running && <Row label="Tidewater" to="/settings/updates">Version {updates.running.set}</Row>}
          {offer && !offer.security && (
            <Row label="Update" to="/settings/updates">
              Tidewater {offer.set} is available
            </Row>
          )}
          {/* An apt install: the computer's own list says something newer is out (Settings > Updates has the line). */}
          {!offer && updates?.apt?.state === "newer" && (
            <Row label="Update" to="/settings/updates">A newer version of Tidewater is out</Row>
          )}
          {lines.map((l) => {
            const tab = plugins.find((p) => p.id === l.plugin)?.tabs[0];
            return (
              <Row key={l.plugin} label={l.label} to={tab ? tabPath(l.plugin, tab.key) : undefined}>
                {/* Off for now: its own line and number are from before, or about AWS not answering. */}
                {paused.has(l.plugin) ? OFF_FOR_NOW : <span className={l.tone === "broken" ? "text-crit" : l.tone === "attention" ? "text-warn" : ""}><Said text={nowLine(l)} /></span>}
                {!paused.has(l.plugin) && l.numbers[0] && <span className="line-gap ms-1.5 font-mono text-[12px] text-muted">{fmt(l.numbers[0].value)} {l.numbers[0].label.toLowerCase()}</span>}
              </Row>
            );
          })}
          {failure ? (
            <CardFailed what="Now" again={now.refetch} asking={now.isFetching} className="py-2">
              <p className="text-caption text-warn">
                What the tools are doing could not be read just now{now.data && <>; the lines above are from <Time at={now.dataUpdatedAt} look="clock" /></>}.{because(failure)}
              </p>
            </CardFailed>
          )
            : lines.length === 0 && (
              <div className="py-2 text-caption text-muted">
                <p>No tool reports a Now line yet.</p>
                <p>{regs.length ? "Nothing to do: a tool's line shows here once it sends one." : `Each tool you add brings its own line. ${OPERATE_PLACE} lists the tools you can add.`}</p>
              </div>
            )}
        </div>
      )}
    </section>
  );
}

/** Same box, small: the worst state's dot for the top bar; amber when the lines could not be read, grey until they have
 *  been: never green for what is not known. */
export function useNowTone(me?: Me) {
  const now = usePluginNow(me);
  const failure = useFailure("now", now);
  // A tool that is off for now is neither broken nor in need of a look.
  const paused = usePaused();
  const lines = now.data?.lines.filter((l) => !paused.has(l.plugin));
  const tone = worstTone(lines);
  return { team: isTeam(me), broken: brokenLines(lines),
    /** A tool's line wants a look (amber), and is not only waiting for its setup. */
    look: (lines || []).some((l) => l.tone === "attention" && !l.setup_step), tone: tone !== "ok" ? tone : failure ? "warn" as const : now.data ? tone : "muted" as const };
}
