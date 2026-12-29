import { useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { PageHead, Problem } from "@/components/blocks/page-head";
import { usePluginActions } from "@/components/blocks/plugin-kit";
import { ReadProblem, useFailure, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { StatusPill } from "@/components/ui/status-pill";
import { usePressing } from "@/lib/once";
import { setupPath, usePlugins } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { toolPath } from "@/lib/tool-page";
import { pageKey, readSettings, useExample, useToolSettings, type Box, type SwitchRow } from "@/lib/tool-settings";
import { ToolConnection, useAwsShown, useAwsTools, wordsOf } from "@/pages/aws-connection";
import { MayDo } from "@/pages/tool-page/MayDo";
import { useToast } from "@/shell/toast";
import { useItemName } from "@/shell/item-name";

// Settings > a tool that answers its own settings page: what it may
// do, the account it works in, what it only reports until somebody switches it on, and its AWS connection as before.

/** The words of this page. */
export const S = {
  title: (full: string) => `${full} settings`,
  sub: (things: string) => `What Tidewater may do with your ${things}, and in which AWS account.`,
  on: "Connected", paused: "Off for now", not: "Not connected", wrong: "Wrong account",
  offTitle: (full: string) => `${full} is not turned on yet`,
  offText: (things: string) => `Turn it on to see your ${things} here. You pick what it may do, and nothing in AWS changes until you say so there.`,
  turnOn: (full: string) => `Turn on ${full}`,
  mayDo: "What it may do",
  reported: "Only reported until you switch it on",
  checking: "Checking…", same: "Checked again. It is still the same.",
} as const;

/** Something is wrong, in the tool's own words, with its one button. */
export function WrongBox({ box, onPress, busy, label }: { box: Box; onPress: () => void; busy?: boolean; /** The button's words while it works. */ label?: string }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-card border border-crit/40 bg-crit-soft px-[18px] py-4">
      <div className="min-w-0 flex-[1_1_340px] [overflow-wrap:anywhere]"><b className="mb-0.5 block font-semibold text-crit">{box.title}</b>{box.line}</div>
      {box.button && <Button variant="primary" disabled={busy} onClick={onPress} className="max-md:flex-[1_1_100%]">{(busy && label) || box.button}</Button>}
    </div>
  );
}
/** Nothing to show: why, and what to do. */
export function EmptyCard({ title, line, children }: { title: string; line: string; children?: ReactNode }) {
  return (
    <Card className="py-10 text-center sm:py-10">
      <h2 className="font-serif text-[20px] font-medium">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-[460px] text-muted">{line}</p>
      {children && <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>}
    </Card>
  );
}

/** One line of a card with its button at the end; on a phone the button goes under it. */
const Line = ({ title, children, button }: { title: string; children: ReactNode; button: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0">
    <div className="min-w-0 flex-[1_1_240px]"><b className="font-semibold">{title}</b>{children}</div>
    {button}
  </div>
);
/** A small grey line. */
const Small = ({ children }: { children: ReactNode }) => <p className="text-[13px] text-muted">{children}</p>;

/** A tool's settings about AWS: what Tidewater may do with it, in which account, and how to change or disconnect that. */
export function ToolSettingsPage({ plugin }: { plugin: string }) {
  const me = useMe().data;
  const info = usePlugins(me).data?.plugins.find((p) => p.id === plugin);
  const w = wordsOf({ tool: plugin, name: info?.name ?? plugin }), things = w.things ?? "things in AWS";
  const example = useExample();
  const q = useToolSettings(plugin, true);
  const failure = useFailure(`settings ${plugin}`, q);
  const awsShown = useAwsShown();
  const aws = useAwsTools(awsShown).data?.find((t) => t.tool === plugin);
  const qc = useQueryClient();
  const actions = usePluginActions(plugin);
  const toast = useToast();
  const { busy, problem: trouble, press } = usePressing();
  const d = q.data, works = d?.state === "on" && !d.wrong;
  useItemName(S.title(w.name));

  const lookAgain = () => press(async () => {
    const now = await readSettings(plugin, example, true);
    qc.setQueryData(pageKey(plugin, example), now);
    if (now.wrong) toast(S.same, "warn");
  });
  const head = (pill?: ReactNode) => <PageHead title={S.title(w.full)} pills={false} extra={pill} sub={S.sub(things)} />;

  if (!d) return (
    <div className="flex flex-col gap-5">
      {head()}
      {failure ? <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} /> : <Waiting what="the settings" tool={w.name} />}
      {/* Its connection and Disconnect are the console's own: there also when the tool cannot say how it is set. */}
      {!!failure && awsShown && <ToolConnection tool={plugin} />}
    </div>
  );
  if (d.state === "off" || d.state === "left") return (
    <div className="flex flex-col gap-5">
      {head(<StatusPill tone="muted">{S.not}</StatusPill>)}
      {d.state === "left" && awsShown ? <ToolConnection tool={plugin} /> : (
        <EmptyCard title={S.offTitle(w.full)} line={S.offText(things)}>
          <Button variant="primary" asChild><Link to={info?.setup_page ? toolPath(plugin) : aws?.step ? setupPath(plugin, aws.step) : "/first-run"}>{S.turnOn(w.full)}</Link></Button>
        </EmptyCard>
      )}
    </div>
  );

  const switchRow = (s: SwitchRow) => (
    <Line key={s.key} title={s.label} button={<Button disabled={s.off} aria-label={`${s.button}: ${s.label}`} onClick={() => actions.run({ key: s.key, label: s.button, plan: s.plan })}>{s.button}</Button>}>
      <Small>{s.line}</Small>
      {/* Why it is grey, unless the box above or its own line says it. */}
      {s.off && !!s.why && s.why !== d.wrong?.title && !s.line.includes(s.why) && <Small>{s.why}</Small>}
    </Line>
  );
  const middle = (
    <>
      <MayDo tool={plugin} off={!works} other={d.level && (
        <Card>
          <CardTitle className="mb-2">{S.mayDo}</CardTitle>
          {d.level.title && <b className="font-semibold">{d.level.title}</b>}
          <p className="text-muted">{d.level.text}</p>
          {!info?.setup_page && d.level.why && <p className="mt-2 text-caption text-muted">{d.level.why}</p>}
        </Card>
      )} />
      {d.switches.length > 0 && <Card><CardTitle className="mb-3">{S.reported}</CardTitle><div>{d.switches.map(switchRow)}</div></Card>}
    </>
  );
  return (
    <div className="flex flex-col gap-5" data-unread={failure ? "" : undefined}>
      {head(d.wrong ? <StatusPill tone="crit">{S.wrong}</StatusPill> : d.state === "paused" ? <StatusPill tone="muted">{S.paused}</StatusPill>
        : d.state === "on" ? <StatusPill tone="ok">{S.on}</StatusPill> : undefined)}
      {!!failure && <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} />}
      {!!trouble && <Problem error={trouble} />}
      {d.wrong && <WrongBox box={d.wrong} busy={busy} label={S.checking} onPress={lookAgain} />}
      {awsShown ? <ToolConnection tool={plugin} middle={middle} line={d.account} /> : middle}
      {actions.panel}
    </div>
  );
}
