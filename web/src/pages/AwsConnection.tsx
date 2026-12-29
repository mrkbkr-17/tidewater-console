import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Loading, PageHead, Problem } from "@/components/blocks/page-head";
import { ReadProblem, useFailure } from "@/components/blocks/tool-read";
import { AccountNumber } from "@/components/ui/account-number";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SubHead } from "@/components/ui/heading";
import { StatusPill } from "@/components/ui/status-pill";
import { useHere } from "@/lib/drafts";
import { usePlugins } from "@/lib/plugins";
import { isTeam, useMe } from "@/lib/queries";
import { useToolView } from "@/lib/tool-page";
import { TeamSignIn } from "@/pages/aws-address";
import { ConnectButton, isOn, Mono, StatePill, toolPage, useAwsChange, useAwsTools, W, wordsOf, type Tool } from "@/pages/aws-connection";
import { Rich } from "@/pages/first-run/connect-parts";
import { regionName } from "@/pages/first-run/connect-words";
import { useAccounts } from "@/pages/setup/accounts";
import { W as SETUP } from "@/pages/sign-in/setup-words";
import { placeNow, usePortal, useSignInChoice } from "@/pages/sign-in/state";

// Settings > AWS connection: first what is connected, then the page where the team signs in to AWS.
// What can be done to a tool that is connected (turn off for now, disconnect) is on that tool's own tab, where its name leads. A tool that
// is off for now or not connected has its one button in its row; when connecting again did not work, the tool's tab opens and says why.

/** The words of this page. */
export const L = {
  sub: "What Tidewater is connected to in AWS, and the page where your team signs in to AWS.",
  title: "Connected now",
  count: (n: number) => (n ? `${n} ${n === 1 ? "tool" : "tools"} connected` : "No tool connected"),
  account: ["Tidewater AWS account", "The account Tidewater manages. All your tools use it."],
  region: ["Region", "Where Tidewater makes new things, such as buckets."],
  main: [SETUP.main.mainLabel, SETUP.main.mainLine],   // one text for the box, here and in the first setup
  signIn: ["Sign-in to Tidewater", "With AWS", "Every tool uses it."],
  heads: ["Tool", "What it may do", "Stack in AWS", "State"],
  change: "You chose the account and the region in the first setup. They stay as they are while a tool is connected. To change what a tool may do, turn it off for now or disconnect it, open that tool’s tab above.",
  failed: "The last disconnect did not finish.",
  left: "Its stack is still in AWS.",
  off: "Not set up on this computer.",
  paused: "Nothing is sent to AWS. This computer keeps its key.",
  gone: "AWS did not accept this computer.",
  again: (n: string) => `Connect ${n} again`,
  none: "No tool on this computer connects to AWS.",
} as const;

const isPaused = (t: Tool) => t.state === "paused" || t.state === "gone";
/** What there is to know of a tool that isn't simply connected. */
const detail = (t: Tool): string => (t.state === "on" ? "" : t.state === "failed" ? L.failed : t.state === "paused" ? L.paused : t.state === "gone" ? L.gone
  : t.state === "left" ? L.left : t.state === "off" ? t.anotherWay || L.off : t.error);
/** The one value all of them have; "" when they differ or there is none. */
const same = (values: string[]) => (new Set(values).size === 1 ? values[0] : "");

const Fact = ({ name, value, line }: { name: string; value: ReactNode; /** **bold** as in the setup's texts. */ line: string }) => (
  <div className="min-w-0 rounded-area border border-line bg-panel-2 px-4 py-3"><dt className="text-[13px] text-muted">{name}</dt>
    <dd><span className="my-0.5 block text-[15px] font-semibold [overflow-wrap:anywhere]">{value}</span><span className="block text-[13px] text-muted"><Rich text={line} strong="font-semibold" /></span></dd></div>
);

/** place: the tools are not all in one account and region, so each row says its own. */
function ToolRow({ t, place, change }: { t: Tool; place: boolean; change: ReturnType<typeof useAwsChange> }) {
  const w = wordsOf(t), info = usePlugins().data?.plugins.find((p) => p.id === t.tool), here = isOn(t) || isPaused(t);
  const page = useToolView(t.tool, here && !!info?.setup_page).data?.page, level = here && page?.levels.find((l) => l.value === page.level)?.title;
  const cell = "py-3 pe-4 align-top", said = detail(t);
  return (
    <tr className="border-t border-line">
      <th scope="row" className={`${cell} text-start font-normal`}><Link to={toolPage(t.tool)} className="font-semibold hover:underline">{w.full}</Link>
        {said && <span className="block text-[13px] text-muted">{said}</span>}
        {place && here && t.stack && <span className="block text-[13px] text-muted"><AccountNumber number={t.stack.account} />, {t.stack.region}</span>}</th>
      <td className={cell}>{level || <span className="text-muted">–</span>}</td>
      <td className={cell}>{t.stack ? <Mono>{t.stack.stack}</Mono> : <span className="text-muted">–</span>}</td>
      <td className="py-3 align-top"><div className="flex flex-col items-start gap-2 sm:items-end"><StatePill tool={t} />
        {isPaused(t) ? <Button aria-label={L.again(w.name)} disabled={!!change.busy} onClick={() => void change.ask(t, "resume")}>{change.busy === t.tool ? W.resuming : W.resume}</Button>
          : !here && t.state !== "silent" && !t.anotherWay && <ConnectButton tool={t} short />}</div></td>
    </tr>
  );
}

function ConnectedNow({ list, change }: { list: Tool[]; change: ReturnType<typeof useAwsChange> }) {
  usePortal();   // reads the setup's own notes, which have the main account's number
  const { main, one } = useAccounts(), choice = useSignInChoice(!useMe().data?.sample).data;
  const stacks = list.filter((t) => isOn(t) || isPaused(t)).flatMap((t) => (t.stack ? [t.stack] : []));
  const account = same(stacks.map((s) => s.account)), region = same(stacks.map((s) => s.region)), on = list.filter(isOn).length;
  const withAws = choice?.on && choice.choice === "aws" && !choice.from_settings;
  return (
    <Card className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5"><SubHead className="text-[17px] font-semibold">{L.title}</SubHead><StatusPill tone={on ? "ok" : "muted"}>{L.count(on)}</StatusPill></div>
      {(account || region || withAws) && <dl className="grid gap-2.5 sm:grid-cols-2">
        {account && <Fact name={L.account[0]} value={<AccountNumber number={account} />} line={L.account[1]} />}
        {region && <Fact name={L.region[0]} value={regionName(region)} line={L.region[1]} />}
        {withAws && main && !one && <Fact name={L.main[0]} value={<AccountNumber number={main} />} line={L.main[1]} />}
        {withAws && <Fact name={L.signIn[0]} value={L.signIn[1]} line={L.signIn[2]} />}
      </dl>}
      {list.length ? <div className="overflow-x-auto"><table className="w-full border-collapse text-[14px]">
        <thead><tr className="text-start text-[13px] text-muted">{L.heads.map((h, n) => <th key={h} scope="col" className="pb-2 pe-4 text-start font-medium last:pe-0">{n < 3 ? h : <span className="sr-only">{h}</span>}</th>)}</tr></thead>
        <tbody>{list.map((t) => <ToolRow key={t.tool} t={t} change={change} place={!!stacks.length && !(account && region)} />)}</tbody>
      </table></div> : <p className="text-muted">{L.none}</p>}
      {!!stacks.length && <p className="text-[13px] text-muted">{L.change}</p>}
    </Card>
  );
}

/** Settings > AWS connection. Each half is there only when the server says it is served (Me, aws_disconnect_page and aws_address). */
export function AwsConnectionPage() {
  const me = useMe();
  const team = isTeam(me.data);
  const address = team && !!me.data?.aws_address, tools = team && me.data?.aws_disconnect_page === true;
  const q = useAwsTools(tools);
  const failure = useFailure("settings-aws-tools", q);
  const go = useNavigate();
  const here = useHere();
  const change = useAwsChange((t) => { if (here.current && (t.trouble || (t.state !== "on" && t.state !== "paused"))) go(toolPage(t.tool)); });

  if (me.isLoading) return <Loading what={W.what} />;
  const list = q.data;
  const toolsRegion = same((list ?? []).filter((t) => isOn(t) || isPaused(t)).flatMap((t) => (t.stack ? [t.stack.region] : []))) || placeNow().region || "";
  return (
    <div className="flex flex-col gap-5">
      <PageHead title={W.title} pills={false} sub={L.sub} />
      {change.problem != null && <Problem error={change.problem} />}
      {tools && (list ? <ConnectedNow list={list} change={change} /> : failure ? <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} /> : <Loading what={W.what} />)}
      {address && <TeamSignIn toolsRegion={toolsRegion} />}
    </div>
  );
}
