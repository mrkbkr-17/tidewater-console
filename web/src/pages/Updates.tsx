import { useMutation, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Loading, PageHead } from "@/components/blocks/page-head";
import { ReadProblem, useFailure } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CopyBox } from "@/components/ui/copy-box";
import { StatusPill } from "@/components/ui/status-pill";
import { ApiError, postJson, putJson } from "@/lib/api";
import { arrowKeys } from "@/lib/focus";
import { noAnswer } from "@/lib/lost";
import { useOnce } from "@/lib/once";
import { Time } from "@/components/ui/time";
import { useMe } from "@/lib/queries";
import { sendTabEvent } from "@/lib/tabs";
import { cleanUpdates, PATH, useUpdates, type UpdateOffer, type UpdatesView } from "@/lib/updates";
import { cn } from "@/lib/utils";
import { useToast } from "@/shell/toast";
import { SAMPLE } from "@/shell/sample-words";
import { AptUpdates } from "./UpdatesApt";

// Settings > Updates: which set of versions this console runs, what a newer one brings, and how often it looks. A console installed with apt has the page of UpdatesApt.tsx.

const CHANNELS = [
  { value: "stable", label: "Stable", about: "Sets that passed every check. The default." },
  { value: "edge", label: "Edge", about: "Newest fixes, less tested." },
] as const;
const CHECKS = [
  { value: "daily", label: "Once a day", about: "Reads the published list of sets. Nothing about you or this console is sent." },
  { value: "off", label: "Off", about: "The console never looks, and shows no updates." },
] as const;
const words = (e: unknown) => (e instanceof Error ? e.message : "That did not work.");

/** One choice out of a few, saved as soon as it is picked. Buttons side by side that take the arrow keys, not the boxes of ui/choice-boxes.tsx. */
function Pick({ name, label, options, value, busy, onPick }: {
  /** What the search opens it by. */ name: string; label: string; options: readonly { value: string; label: string; about: string }[]; value: string; busy: boolean;
  onPick: (v: string) => void;
}) {
  return (
    <div data-setting={name} className="flex flex-col gap-2">
      <h2 className="text-[13px] font-medium">{label}</h2>
      <div role="radiogroup" aria-label={label} onKeyDown={arrowKeys("radio")} className="grid gap-3 sm:grid-cols-2">
        {options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={value === o.value} disabled={busy}
            onClick={() => { if (value !== o.value) onPick(o.value); }}
            className={cn("touch-44 flex flex-col gap-0.5 rounded-tile border p-3 text-start transition-colors",
              value === o.value ? "border-accent ring-1 ring-accent" : "border-line hover:border-line-2")}>
            <span className="font-medium">{o.label}</span>
            <span className="text-caption text-muted">{o.about}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** What changes in the offered set: each part, its versions and its notes. */
function Offer({ offer }: { offer: UpdateOffer }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[15px] font-medium">Tidewater {offer.set} is available</h2>
        {offer.security && <StatusPill tone="warn">Security fix</StatusPill>}
        {offer.channel === "edge" && <StatusPill tone="muted">Edge: newest fixes, less tested</StatusPill>}
      </div>
      {!offer.parts.length && <p className="text-caption text-muted">The list of sets does not say what changes in this one.</p>}
      {offer.parts.length > 0 && <ul aria-label="What changes" className="border-b border-line">
        {offer.parts.map((p) => (
          <li key={p.part} className="border-t border-line py-2">
            <div className="flex flex-wrap justify-between gap-2 font-mono text-[13px]">
              <span className="break-all">{p.part}</span>
              <span>{p.from ? `${p.from} → ${p.to}` : p.to}</span>
            </div>
            <p className="text-caption text-muted">{p.notes || "No notes for this part."}</p>
          </li>
        ))}
      </ul>}
    </>
  );
}

/** Why nothing is offered, in one sentence. */
export function quietWords(v: UpdatesView): string {
  if (v.check === "off") return "The update check is off.";
  if (v.problem) return `${v.problem} Nothing is offered until that is put right.`;
  if (v.checked_at === null) return "Not checked yet.";
  if (v.reached === false) return "The last check could not read the published list of sets.";
  return `Nothing newer on ${v.channel === "edge" ? "Edge" : "Stable"}.`;
}

/** What to do about it, if anything. */
export function quietNext(v: UpdatesView): string {
  if (v.check === "off") return "To have the console look, pick Once a day below.";
  if (v.problem) return "";   // its words say what to put right
  if (v.checked_at === null) return "The console looks by itself once a day. Press Check now to look straight away.";
  if (v.reached === false) return "The console tries again by itself. Press Check now to try straight away.";
  return "Nothing to do: the console looks again once a day, and a newer set shows here.";
}

/**
 * Settings > Updates (console team): the newer release set, if one is out, with what changes in each part; which sets
 * this console is offered (Stable or Edge) and whether it looks. Nothing is updated from here. On an apt install the
 * page is another one (UpdatesApt.tsx): what the computer's own package list says, and the one line that updates.
 */
export function UpdatesPage() {
  const me = useMe();
  const q = useUpdates(me.data);
  const qc = useQueryClient();
  const toast = useToast();

  const take = (raw: unknown) => qc.setQueryData(["updates"], cleanUpdates(raw));
  const tell = () => sendTabEvent({ kind: "settings", area: "updates" });
  // Refused because something changed meanwhile (another set is offered): show what is there now.
  const fail = (e: unknown) => {
    toast(words(e), "crit");
    if (e instanceof ApiError && e.status === 409) void q.refetch();
  };
  const check = useMutation({ mutationFn: () => postJson<unknown>(`${PATH}/check`, {}), onSuccess: (raw) => { take(raw); tell(); }, onError: fail });
  const choose = useMutation({
    mutationFn: (change: Record<string, string>) => putJson<unknown>("/api/v1/settings/updates", change),
    onSuccess: (raw) => { take(raw); tell(); toast("Saved", "ok"); },
    // No answer: the choice may be saved all the same, so the page looks before it says (the choices stay off meanwhile).
    onError: async (e, change) => {
      if (!noAnswer(e)) { fail(e); return; }
      const now = await q.refetch();
      if (now.status !== "success" || !now.data) toast("Could not reach the console, so it is not known whether this was saved. Look again once the connection is back.", "crit");
      else if (Object.entries(change).every(([k, v]) => now.data[k as "channel" | "check"] === v)) { tell(); toast("Saved", "ok"); }
      else toast("The connection dropped before the console answered, and this is not saved. Pick it again.", "crit");
    },
  });
  const once = useOnce();
  const failure = useFailure("updates", q);

  if (me.isLoading) return <Loading what="the updates" />;
  if (!q.data) return failure ? <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} /> : <Loading what="the updates" />;
  const v = q.data;
  // apt installed Tidewater here: the page of its own (no check, no choices, one line the person runs).
  if (v.by_apt && v.apt) return <AptUpdates apt={v.apt} />;
  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Updates" pills={false}
        sub={v.running ? `This console runs Tidewater ${v.running.set}.` : `This console runs version ${v.console || "unknown"}, not a numbered set yet.`}
        actions={v.check === "daily" && (
          <Button onClick={() => once(() => check.mutateAsync(), "check")} disabled={check.isPending} className="gap-1.5">
            <RefreshCw className="size-4" aria-hidden />{check.isPending ? "Checking…" : "Check now"}
          </Button>
        )} />
      <Card>
        <div className="flex flex-col gap-3">
          {v.offer ? (
            <>
              <Offer offer={v.offer} />
              {v.offer.needs_first && <p className="text-[13px] text-warn">This set needs {v.offer.needs_first} or later first.</p>}
              {v.by_apt && <>
                <p className="text-caption text-muted">apt installed this console, so apt updates it. Run this on its machine: it updates every package there, and apt asks before it starts.</p>
                <CopyBox text={v.command} label="the update command" />
              </>}
            </>
          ) : <div><p>{quietWords(v)}</p>{quietNext(v) && <p className="mt-1 text-caption text-muted">{quietNext(v)}</p>}</div>}
          {(v.checked_at !== null || v.reached === false || v.sample) && <p className="text-caption text-muted">
            {v.checked_at !== null && <>Checked <Time at={v.checked_at * 1000} look="ago" />.</>}
            {v.reached === false && v.check === "daily" && ` Last check: ${v.why}.`}
            {v.sample && ` ${SAMPLE.updates}`}
          </p>}
        </div>
      </Card>
      <Card>
        <div className="flex flex-col gap-5">
          {v.file_problem && <p role="status" className="rounded-tile bg-warn-soft px-3 py-2 text-[13px] text-warn [overflow-wrap:anywhere]">{v.file_problem}</p>}
          <Pick name="channel" label="Channel" options={CHANNELS} value={v.channel} busy={choose.isPending} onPick={(channel) => once(() => choose.mutateAsync({ channel }), "choose")} />
          <Pick name="look" label="Look for updates" options={CHECKS} value={v.check} busy={choose.isPending} onPick={(c) => once(() => choose.mutateAsync({ check: c }), "choose")} />
        </div>
      </Card>
    </div>
  );
}
