import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, type ReactNode } from "react";
import { Coded } from "@/components/blocks/help-card";
import { PageHead } from "@/components/blocks/page-head";
import { Waiting } from "@/components/blocks/tool-read";
import { AccountNames } from "@/components/ui/account-names";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getJson } from "@/lib/api";
import { useScreen } from "@/lib/use-screen";
import { StepsCard, ToolSteps, useAccounts, useOpen, type Whose } from "@/pages/setup/aws/ToolSteps";
import type { AwsStep } from "@/pages/setup/aws/AwsSteps";
import { promptOf, TW } from "@/pages/setup/aws/tool-words";
import { StepButton } from "@/pages/setup/aws/turn";
import type { StepPage } from "@/pages/setup/aws/way";
import { AskStar } from "@/pages/setup/HelpPair";
import { Folded } from "@/pages/setup/tools/parts";
import { LINK } from "@/pages/sign-in/setup-parts";

// The Costs pages with steps on AWS, and the quiet card before AWS splits costs by tag.
// Each is a page of its own in the place of the costs, at ?steps=, so the browser's Back leaves it. The tool sends the four itself (/v1/pages/steps-tags and
// so on) and they are drawn as sent; the words here are for a tool from before that.

/** The four pages with steps, as they stand in the address after `steps=`. */
export const COST_STEPS = ["tags", "linked", "optimizer", "explorer"] as const;
/** One of them. */
export type CostStep = (typeof COST_STEPS)[number];

const OF: Record<CostStep, { title: string; whose: Whose; page: StepPage; open: string; goal: string }> = {
  tags: { title: "Turn on your tags in AWS’s bill", whose: "main", page: "tags", open: "Open Cost allocation tags in AWS", goal: "turn on my cost allocation tags in AWS’s bill, in my main AWS account" },
  linked: { title: "Let this account see its own costs", whose: "main", page: "costs", open: "Open Billing in AWS", goal: "let my AWS account see its own costs, with one tick in my main AWS account" },
  optimizer: { title: "Turn on AWS Compute Optimizer", whose: "managed", page: "compute-optimizer", open: "Open Compute Optimizer in AWS", goal: "turn on AWS Compute Optimizer for this account only" },
  explorer: { title: "Open Cost Explorer once", whose: "managed", page: "costs", open: "Open Billing in AWS", goal: "open Cost Explorer once in this account, so AWS starts to count its costs" },
};

const USUAL = ["Owner", "Project", "Environment"];
/** The tags of Settings, Tags, or the usual three while there are none. own: they are from there. */
function useTags(on: boolean): { tags: string[]; own: boolean } | undefined {
  const q = useQuery({ queryKey: ["tag-rules"], enabled: on, retry: false, queryFn: () => getJson<{ rules?: { key?: unknown }[] }>("/api/v1/settings/tags") });
  if (on && q.isPending) return undefined;
  const said = Array.isArray(q.data?.rules) ? q.data.rules.map((r) => r?.key).filter((k): k is string => typeof k === "string" && !!k.trim()) : [];
  return said.length ? { tags: said, own: true } : { tags: USUAL, own: false };
}

/** name: what the tool is called. tryAgain: reads the costs again, for who may. */
export function CostSteps({ which, name, plugin, close, go, tryAgain }: { which: CostStep; name: string; plugin: string; close: () => void; go: (s: CostStep) => void; tryAgain?: () => void }) {
  const source = `/v1/pages/steps-${which}`, sent = useScreen(plugin, source), theirs = sent.data?.aws_steps;
  const p = OF[which], at = useAccounts(plugin), tags = useTags(which === "tags"), top = useRef<HTMLDivElement>(null);
  const open = useOpen({ whose: p.whose, at, page: p.page, words: p.open });
  useEffect(() => { window.scrollTo?.(0, 0); top.current?.focus({ preventScroll: true }); }, [which]);
  const again = which === "linked" && tryAgain && <StepButton onClick={tryAgain}>Try again</StepButton>;
  let lead = "", rest: AwsStep[] = [], undo: ReactNode, more: ReactNode, denied: ReactNode;
  if (which === "tags") {
    const names = tags?.tags ?? USUAL;
    lead = `Then ${name} can split costs by project and owner. It’s free, and nothing changes for your servers or buckets.`;
    rest = [{ title: "Tick your tags", line: <><span className="my-1 block font-mono [overflow-wrap:anywhere]">{names.join(", ")}</span>
        {tags?.own && "These are the tags from Settings, Tags. "}{name} uses Owner and Project. Capitals must match. Not in the list? AWS shows a new tag up to a day after its first use.</> },
      { title: "Choose the Activate button" },
      { title: "To include earlier months, choose the “Backfill tags” button", line: "It’s at the top right. Choose the first month, up to 12 months back, then the Confirm button. You can skip this." }];
    undo = `${name} shows the split by itself, in about a day. To undo it, tick the tags on the same page and choose the Deactivate button.`;
  } else if (which === "linked") {
    lead = "AWS keeps the costs of this account from everyone in it. Your main account can change that.";
    rest = [{ title: "In the menu on the left, choose “Cost Management Preferences”" },
      { title: "On the tab General, tick “Linked account access”", line: "It’s under “Member account permissions”. AWS has one switch for all your accounts. Each one then sees its own costs, never another’s." },
      { title: "Choose the “Save preferences” button" }, { title: "Come back here and try again", does: again }];
    undo = "To undo it, clear the same tick.";
  } else if (which === "optimizer") {
    lead = `It’s AWS’s free check for things you pay for but don’t use. ${name} shows what it finds.`;
    rest = [{ title: "Choose the “Get started” button", line: "No such button? Then it’s on already, and you’re done." }, { title: "Choose the “Opt in” button", line: "If AWS asks for which accounts, choose “Only this account”." }];
    undo = `AWS watches for at least 14 days before it calls something idle. ${name} then shows it by itself.`;
  } else {
    lead = "AWS starts to count this account’s costs when someone opens Cost Explorer for the first time.";
    rest = [{ title: "In the menu on the left, choose “Cost Explorer”" }, { title: "On the page “Welcome to Cost Explorer”, choose the “Launch Cost Explorer” button", line: "No such page? Then it’s on already, and you’re done." }];
    undo = `${name} shows the first numbers by itself, in about a day. Earlier months take a few days more.`;
    denied = <p>If this account belongs to an organization, its main account decides who sees costs. <button type="button" className={LINK} onClick={() => go("linked")}>{OF.linked.title}</button></p>;
    more = <Folded title={TW.denied.title}>{denied}</Folded>;
  }
  // The steps' own titles only, as they stand in the code: a tag's name is not in the prompt.
  const prompt = promptOf(p.title, p.goal, [p.open, ...rest.map((s) => String(s.title))]);
  return (
    <div ref={top} tabIndex={-1} className="flex max-w-[820px] flex-col gap-4 outline-none" data-testid="costs-steps">
      <PageHead title={(theirs && sent.data?.title) || p.title} sub={theirs ? theirs.line && <Coded text={theirs.line} /> : sent.isPending ? undefined : lead} pills={false} extra={<AskStar task={theirs?.task || p.title} prompt={theirs?.prompt || prompt} />} />
      {sent.isPending ? <Waiting what="the steps" />
        : theirs ? <ToolSteps doc={{ ...theirs, line: undefined, prompt: undefined }} plugin={plugin} source={source} denied={denied} last={again} />
        : at && (which !== "tags" || tags) ? <StepsCard whose={p.whose} at={at} steps={[...open, ...rest]} undo={undo} more={more} /> : <Waiting what="the steps" />}
      <div><Button onClick={close}>Back to {name}</Button></div>
    </div>
  );
}

/** Only where the costs by project or by owner would stand. */
export function NotSplit({ by, name, show, hide }: { by: string; name: string; show: () => void; hide: () => void }) {
  return (
    <Card className="flex flex-col items-start gap-3" data-testid="tags-off">
      <div><h2 className="font-semibold">Not split by {by} yet</h2>
        <p className="mt-1 max-w-[70ch] text-muted"><AccountNames>AWS leaves tags off its bill until someone turns them on in your main AWS account. It’s free and optional. Everything else in {name} works without it.</AccountNames></p></div>
      <div className="flex flex-wrap gap-2"><Button onClick={show}>Show me how</Button><Button onClick={hide}>Hide “By project” and “By owner”</Button></div>
    </Card>
  );
}
