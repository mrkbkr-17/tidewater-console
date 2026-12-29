import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Problem } from "@/components/blocks/page-head";
import { PickCards } from "@/components/blocks/pick-cards";
import { FormView } from "@/components/blocks/plugin-kit";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusPill } from "@/components/ui/status-pill";
import { ApiError } from "@/lib/api";
import { allPath, lookForMore, manyKey, manyPath, saveLater, useManyCards, type Later, type ManyCards } from "@/lib/manage-many";
import { useOnce, usePressing } from "@/lib/once";
import type { FieldDef } from "@/lib/plugins";
import { useToast } from "@/shell/toast";
import { Buttons, Head, Quiet } from "./parts";
import { M } from "./words";

// Two cards in the settings of a tool that can manage many buckets: what is there now, and what to do with buckets made later.

const LINK = "touch-44 font-medium text-accent hover:underline";

/** In a tool's settings: what is there already, and what happens with what is made later. Nothing for a tool that has no such pages. */
export function ManageManyCards({ plugin, enabled }: { plugin: string; enabled: boolean }) {
  const d = useManyCards(plugin, enabled).data;
  if (!d || d.state === "none") return null;
  return <><HaveCard plugin={plugin} d={d} />{d.later && <LaterCard key={`${d.later.mode} ${d.later.since}`} plugin={plugin} later={d.later} main={!d.can_choose} />}</>;
}

/** One number with its name and a line. */
const Fact = ({ label, value, children }: { label: string; value: number; children?: React.ReactNode }) => (
  <div className="flex flex-col gap-0.5 rounded-tile border border-line bg-panel-2 px-4 py-3">
    <dt className="text-[13px] text-muted">{label}</dt><dd className="text-[20px] font-semibold">{value.toLocaleString("en-US")}</dd><dd className="text-[13px] text-muted">{children}</dd>
  </div>
);

/** Looks for buckets now, for one that was made or let go since the last check. Not drawn where the tool can't start a check. */
function LookAgain({ plugin, d }: { plugin: string; d: ManyCards }) {
  const qc = useQueryClient();
  const { busy, problem, press } = usePressing();
  if (!d.check?.may) return null;
  const looking = busy || d.check.running;
  const look = () => void press(async () => { qc.setQueryData(manyKey(plugin, "cards"), await lookForMore(plugin)); });
  return <>{!!problem && <Problem error={problem} />}<Buttons><Button disabled={looking} onClick={look}>{looking ? M.looking : M.look}</Button></Buttons></>;
}

/** How many buckets are managed and how many are not, and the way to choose some. */
function HaveCard({ plugin, d }: { plugin: string; d: ManyCards }) {
  const run = d.run, running = run?.state === "running", n = d.can_choose;
  const seeRun = (label: string) => <Link className={LINK} to={manyPath(plugin, "run")}>{label}</Link>;
  if (d.state !== "ok") return <Card className="flex flex-col gap-3"><Head>{M.have}</Head><p>{d.state === "view" ? M.view : M.never}</p><LookAgain plugin={plugin} d={d} /></Card>;
  return (
    <Card className="flex flex-col gap-3">
      <Head>{M.have}</Head>
      <dl className="grid gap-3 sm:grid-cols-3">
        <Fact label={M.managed} value={d.managed}>{M.managedLine}</Fact>
        <Fact label={M.not} value={n}>{n > 0 && M.notLine}</Fact>
        <Fact label={M.cannot} value={d.cannot}>{d.cannot > 0 && <Link className={LINK} to={`${manyPath(plugin)}?show=cant`}>{M.why}</Link>}</Fact>
      </dl>
      {running ? <><p role="status">{M.going(run.done + run.failed, run.of)}</p><Buttons><Button variant="primary" asChild><Link to={manyPath(plugin, "run")}>{M.see}</Link></Button></Buttons></>
        : n > 0 ? <>
          <p>{M.explain}</p>
          <Buttons><Button variant="primary" asChild><Link to={allPath(plugin)}>{M.all(n)}</Link></Button><Button asChild><Link to={manyPath(plugin)}>{M.some}</Link></Button></Buttons>
          <Quiet>{M.check}</Quiet></> : <p>{M.none(d)}</p>}
      {run && !running && <p>{seeRun(M.last)}</p>}
      {!running && <LookAgain plugin={plugin} d={d} />}
      {!!d.notes && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
          <div className="min-w-0 flex-1 basis-60"><p className="font-semibold">{M.notesCount(d.notes)}</p><Quiet>{M.notesShort}</Quiet></div>
          <Button asChild><Link to={manyPath(plugin, "notes")}>{M.seeTable}</Link></Button>
        </div>
      )}
    </Card>
  );
}

/** What happens with a bucket that is made later: the choice, and its Save. */
function LaterCard({ plugin, later, main }: { plugin: string; later: Later; /** Nothing else on the page is the thing to do. */ main: boolean }) {
  const [pick, setPick] = useState(later.mode);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [refused, setRefused] = useState(0);
  const [failed, setFailed] = useState<unknown>(null);
  const qc = useQueryClient(), toast = useToast(), once = useOnce();
  const save = (fields?: Record<string, unknown>) => once(async () => {
    setBusy(true); setFailed(null); setProblems({});
    try {
      const now = await saveLater(plugin, pick, fields);
      qc.setQueryData<ManyCards>(manyKey(plugin, "cards"), (was) => (was ? { ...was, later: now } : was));
      toast(now.mode === "manage" ? M.savedOn : M.savedOff, "ok");
    } catch (e) {
      const { mode, ...named } = e instanceof ApiError ? e.fields : {};
      setProblems(named); setRefused((n) => n + 1);
      if (mode || !Object.keys(named).length) setFailed(mode ? new Error(mode) : e);
    } finally { setBusy(false); }
  });
  // Saved by itself already, it can always be turned back; else only where the tool says that it may.
  const off = !later.may && later.mode !== "manage";
  const ways: FieldDef = { key: "made-later", label: M.later, kind: "choice", drawn: "cards", choices: [
    { value: "choose", label: M.choose, line: M.chooseLine }, { value: "manage", label: M.self, line: off && later.why ? later.why : M.selfLine, disabled: off }] };
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><Head>{M.later}</Head><StatusPill tone={later.mode === "manage" ? "ok" : "muted"}>{later.mode === "manage" ? M.laterOn : M.laterOff}</StatusPill></div>
      <PickCards f={ways} value={pick} set={(v) => { setPick(v === "manage" ? "manage" : "choose"); setProblems({}); setFailed(null); }} inner={() => null} />
      {later.last?.text && <Quiet>{later.last.text}</Quiet>}
      {failed != null && <Problem error={failed} />}
      {pick === "manage" ? (
        <FormView plugin={plugin} doc={{ ...later.form, kind: "form", title: M.later, submit: { label: M.save, plan: {} } }} answers={later.answers ?? undefined} onSubmit={save} busy={busy} problems={problems} refused={refused} />
      ) : later.mode !== "choose" && <Buttons><Button variant={main ? "primary" : "default"} disabled={busy} onClick={() => save()}>{M.save}</Button></Buttons>}
    </Card>
  );
}
