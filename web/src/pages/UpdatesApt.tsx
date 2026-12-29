import { useState } from "react";
import { PageHead } from "@/components/blocks/page-head";
import { Card } from "@/components/ui/card";
import { CopyBox } from "@/components/ui/copy-box";
import { StatusPill, type Tone } from "@/components/ui/status-pill";
import { Time } from "@/components/ui/time";
import type { AptPart, AptView, Channel } from "@/lib/updates";
import { cn } from "@/lib/utils";

// Settings > Updates on a computer where Tidewater was installed with apt. The page only shows what the computer knows; the person runs the update themself, in a terminal.

const COUNT = ["", "", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const LOOKS = "The line below looks, and updates if there is something.";
const newerParts = (a: AptView) => a.parts.filter((p) => p.newer).length;

/** The pill, the headline and the sentence under it, for each state. */
export function aptWords(a: AptView): { pill: string; tone: Tone; headline: string; under: string } {
  const n = newerParts(a);
  if (a.state === "current") return { pill: "Up to date", tone: "ok", headline: "Everything is up to date.",
    under: "Nothing to do. When something newer is out, this page and Home say so." };
  if (a.state === "newer") return { pill: "Update ready", tone: "info",
    headline: n === 1 ? "A newer version of 1 part is out." : "Newer versions of " + n + " parts are out.",
    under: "Updating is one line that you run yourself. It is below, with what it does." };
  if (a.state === "stale") return { pill: "Not sure", tone: "warn", headline: "There may be something newer.",
    under: "This computer has not looked for new versions for " + (a.days === null ? "more than 7" : a.days) + " days, so Tidewater cannot say. " + LOOKS };
  if (a.state === "never") return { pill: "Not sure", tone: "warn", headline: "Tidewater cannot tell on this computer.",
    under: "Tidewater finds no record of when this computer last looked for new versions. Some computers never write it down, so this page may say " +
      'the same after you run the line below. The line itself tells you: if it says "Upgrading: 0", you have the newest.' };
  // The list is fresh, but what this computer said of a part could not be read.
  return { pill: "Not sure", tone: "warn", headline: "Tidewater cannot tell yet.",
    under: "This computer's list of software could not be read just now. " + LOOKS };
}

/** "What you should see", once the line is run. */
export function aptSee(a: AptView): string {
  if (a.state !== "newer") return 'either the parts with their new versions and the question "Do you want to continue?" (type Y and press Enter), or "Upgrading: 0", which means you already have the newest (older versions of apt write "0 upgraded").';
  const n = newerParts(a);
  const parts = n === 1 ? "the part listed with its new version" : "the " + (COUNT[n] || n) + " parts listed with their new versions";
  return parts + ', and the question "Do you want to continue?". Type Y and press Enter.';
}

/** The newer version of one part, or that there is none, or that it is not known. */
function Offered({ part }: { part: AptPart }) {
  if (!part.candidate) return <span className="text-muted">Not known</span>;
  if (!part.newer) return <span className="text-muted">Same</span>;
  return <span className="font-mono text-[13px] font-semibold text-ok">{part.candidate}</span>;
}

/** When the computer last refreshed its list: "today at 06:25", or the day. */
function Looked({ at }: { at: number | null }) {
  if (at === null) return <>When this computer last looked for new versions is not known.</>;
  const ms = at * 1000;
  const today = new Date(ms).toDateString() === new Date().toDateString();
  return <>This computer last looked for new versions {today ? <>today at <Time at={ms} look="clock" /></> : <>on <Time at={ms} look="day" /></>}.</>;
}

/** The bold start of a line. */
const Lead = ({ children }: { children: string }) => <b className="font-semibold text-fg">{children}</b>;

/** What to do with the line that updates. */
const STEPS = (
  <ol className="flex list-decimal flex-col gap-1.5 ps-[22px]">
    <li>Open a terminal on the computer that runs Tidewater.</li>
    <li>Copy this line, paste it and press Enter. It asks for your password.</li>
  </ol>
);
const CHANNEL = {
  stable: { label: "Stable", about: "Versions that passed every test." },
  edge: { label: "Edge", about: "Newest fixes, less tested." },
} as const;
/** The line that switches this computer; the person runs it (tidewater_console/channel.py). */
export const channelLine = (to: Channel) => "sudo tidewater-console channel " + to;

/**
 * "Stable or Edge": which one this computer follows, one choice per computer. Picking
 * the other tile only shows how to switch: the page calls nothing and saves nothing, the person runs the line. When
 * the file that says which one could not be read as the install guide writes it, the card says so and shows no line.
 * lineAbove: the update line is on the page (the how-to card is drawn).
 */
export function ChannelCard({ channel, lineAbove }: { channel: Channel | null; lineAbove: boolean }) {
  const [shown, setShown] = useState<Channel | null>(null);
  const want = shown && shown !== channel ? shown : null;
  // Once the person has run the line the answer names the one shown, and the how-to goes away by itself.
  return (
    <Card>
      <div className="flex flex-col gap-3">
        <h2 className="text-[15px] font-semibold">Stable or Edge</h2>
        {channel === null ? (
          <p className="text-muted">Tidewater could not read which one this computer follows, so it shows no line to switch. The file that says where this computer gets Tidewater from is not written the way the install guide writes it.</p>
        ) : (
          <>
            <p className="text-muted">This computer gets <Lead>{CHANNEL[channel].label}</Lead> versions now. Picking a tile only shows you how to switch. Nothing changes until you run the line yourself.</p>
            <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr))]">
              {(["stable", "edge"] as const).map((c) => {
                const on = (want || channel) === c;
                return (
                  <button key={c} type="button" aria-pressed={on} onClick={() => setShown(c)}
                    className={cn("touch-44 flex flex-col gap-0.5 rounded-tile border p-3 text-start transition-colors",
                      on ? "border-accent ring-1 ring-accent" : "border-line hover:border-line-2")}>
                    <span className="font-semibold">{CHANNEL[c].label}</span>
                    <span className="text-caption text-muted">{CHANNEL[c].about} {c === channel ? "What this computer gets now." : "Show me how to switch."}</span>
                  </button>
                );
              })}
            </div>
            {want && (
              <div role="region" aria-label={"How to switch to " + CHANNEL[want].label} className="flex flex-col gap-3 border-t border-line pt-3.5">
                {want === "edge" && <p className="text-muted"><Lead>What Edge means:</Lead> you get each fix as soon as it is built, before it has had the full round of tests. Good for trying things early. Not for a computer other people rely on.</p>}
                {STEPS}
                <CopyBox text={channelLine(want)} label={"the line that switches to " + CHANNEL[want].label} />
                {want === "edge" ? (
                  <>
                    <p className="text-muted"><Lead>What it does:</Lead> it changes one file, the one that tells this computer where Tidewater comes from. It installs nothing. This page then says Edge, and {lineAbove ? "the update line above brings the Edge versions." : "the update line, shown in the terminal when this one is done, brings the Edge versions."}</p>
                    <p className="text-muted"><Lead>To go back:</Lead> run the same line with "stable" in place of "edge". You keep the version you have until Stable catches up with it.</p>
                  </>
                ) : (
                  <>
                    <p className="text-muted"><Lead>What it does:</Lead> it changes one file, the one that tells this computer where Tidewater comes from. It installs nothing and takes nothing away. This page then says Stable. You keep the version you have until Stable catches up with it.</p>
                    <p className="text-muted"><Lead>To go to Edge again:</Lead> run the same line with "edge" in place of "stable".</p>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

/**
 * Settings > Updates on a computer where apt installed Tidewater. The console makes no
 * call for this: the server reads the computer's own package list. There is no button that checks or installs, and no
 * choice to save: the person runs one line themselves, with their password. Stable or Edge is shown, with the line that
 * switches; the page switches nothing.
 */
export function AptUpdates({ apt }: { apt: AptView }) {
  const w = aptWords(apt);
  const newer = apt.state === "newer";
  const how = newer ? "How to update" : "Look now, and update";
  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Updates" pills={false} sub="What is installed on this computer, and whether something newer is out." />
      <Card>
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <StatusPill tone={w.tone}>{w.pill}</StatusPill>
            <h2 className="text-[17px] font-semibold [text-wrap:balance]">{w.headline}</h2>
          </div>
          <p className="text-muted">{w.under}</p>
          <table aria-label="Parts" className="w-full table-fixed border-t border-line text-start">
            <thead>
              <tr className="border-b border-line text-caption text-muted">
                <th scope="col" className="py-2.5 pe-3 text-start font-normal">Part</th>
                <th scope="col" className="py-2.5 pe-3 text-start font-normal">Installed here</th>
                <th scope="col" className="py-2.5 text-start font-normal">Newest offered</th>
              </tr>
            </thead>
            <tbody>
              {apt.parts.map((p) => (
                <tr key={p.package || p.name} className="border-b border-line align-middle">
                  <th scope="row" className="py-3 pe-3 text-start font-medium [overflow-wrap:anywhere]">{p.name}</th>
                  <td className="py-3 pe-3 [overflow-wrap:anywhere]">{p.installed ? <span className="font-mono text-[13px]">{p.installed}</span> : <span className="text-muted">Not known</span>}</td>
                  <td className="py-3 [overflow-wrap:anywhere]"><Offered part={p} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-caption text-muted"><Looked at={apt.refreshed_at} /></p>
        </div>
      </Card>
      {apt.state !== "current" && (
        <Card>
          <div className="flex flex-col gap-3">
            <h2 className="text-[15px] font-semibold">{how}</h2>
            <p className="text-muted">{newer
              ? "This line asks for the newest list, then updates only Tidewater. Nothing else on the computer is changed."
              : "This line asks for the newest list, then updates only Tidewater if something newer is out. Nothing else on the computer is changed."}</p>
            {STEPS}
            <CopyBox text={apt.command} label="the update line" />
            <p className="text-muted"><Lead>What you should see:</Lead> {aptSee(apt)}</p>
            <p className="text-muted"><Lead>What happens next:</Lead> Tidewater restarts by itself, which takes about a minute. You are signed out on purpose, so sign in again. Your settings and your AWS connection stay as they are.</p>
          </div>
        </Card>
      )}
      <ChannelCard channel={apt.channel} lineAbove={apt.state !== "current"} />
      <Card>
        <div className="flex flex-col gap-2.5">
          <h2 className="text-[15px] font-semibold">How Tidewater knows</h2>
          <p className="text-muted">Ubuntu looks for new versions by itself, usually once a day. Debian may only look when you run the update line. The list of newest versions comes from apt.tidewater.tools, and Tidewater reads it here, on this computer.</p>
          <p className="text-muted">Like any website, apt.tidewater.tools can see your computer’s internet address. Tidewater adds nothing about you or your AWS account.</p>
          <p className="text-muted">Nothing is ever installed by itself, and there is no update button here on purpose: Tidewater has no right to install software on this computer. Only you can, with your password.</p>
          {apt.source && <p className="text-caption text-muted">This computer gets Tidewater from <span className="font-mono [overflow-wrap:anywhere]">{apt.source}</span></p>}
        </div>
      </Card>
    </div>
  );
}
