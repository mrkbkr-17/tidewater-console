import type { ReactNode } from "react";
import { Problem } from "@/components/blocks/page-head";
import { AccountBox } from "@/components/ui/account-number";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { Download } from "@/pages/setup/aws/AwsSteps";
import { buildSteps, M, ManageCard, ManageHead, openIn, Others, useAround } from "@/pages/setup/aws/manage";
import type { SetupStep } from "@/pages/setup/look";
import { useAwsWay } from "@/pages/setup/aws/way";
import { Acts } from "@/pages/sign-in/parts";
import { LINK } from "@/pages/sign-in/setup-parts";
import { W as S } from "@/pages/sign-in/setup-words";
import { C, OFF_AT_FIRST, REGIONS, regionName } from "@/pages/first-run/connect-words";
import { ToConsole } from "@/pages/first-run/Nudge";
import { Title } from "./parts";
import { T } from "./words";

// The short pages that connect Amazon S3: the region and "Confirm on AWS"; the pages before them are in before.tsx, those
// about the account and "Amazon S3 is on" in account.tsx. They only draw: first-run/ConnectAws.tsx has the step and every press.

/** Under the setup's own header (App.tsx), as wide as the sign-in pages, with the way back to the console on top. */
export const ShortFrame = ({ children }: { children: ReactNode }) => (
  <div className="mx-auto w-full max-w-[700px] px-4 py-6"><div className="mb-2"><ToConsole /></div>
    <main className="flex flex-col gap-4">{children}</main></div>
);

/** Where new buckets are made. It keeps nothing itself: ConnectAws.tsx has the region. */
export function RegionPage({ region, pick, wrong, busy, next, back, said, made, separate }: { region: string; /** The region the step has. */ said?: string;
  /** The account made for Tidewater, when it is that one: it is opened on AWS next. */ made?: { name: string; number: string }; /** To a separate account, while one can still be made. */ separate?: () => void; pick: (r: string) => void; wrong?: string; busy: boolean;
  /** Keeps the region. The setup file is on the page after it. */ next: () => void; back: () => void }) {
  return (
    <>
      <Title title={T.region.title} lead={T.region.lead} />
      <Card>{made && <AccountBox className="mb-3.5" label={C.apart.forAccount} number={made.number} name={made.name} />}
        <label htmlFor="tw-region" className="mb-1.5 block font-medium">{T.region.label}</label>
        <select id="tw-region" value={region} onChange={(e) => pick(e.target.value)} aria-invalid={!!wrong || undefined} aria-describedby={wrong ? "tw-region-err" : "tw-region-help"}
          className={cn("min-h-[42px] w-full rounded-control border bg-panel px-[11px] py-1.5 max-md:min-h-[44px]", wrong ? "border-crit" : "border-line")}>
          {[...new Set([said, region])].filter((r): r is string => !!r && !REGIONS[r]).map((r) => <option key={r} value={r}>{r}</option>)}
          {Object.keys(REGIONS).map((r) => <option key={r} value={r}>{regionName(r)}</option>)}
        </select>
        {wrong ? <p id="tw-region-err" role="alert" className="mt-2 text-crit">{wrong}</p> : <p id="tw-region-help" className="mt-2 text-caption text-muted">{OFF_AT_FIRST.has(region) ? C.details.regionOff : T.region.help}</p>}
      </Card>
      <Acts><Button variant="primary" disabled={busy} onClick={next}>{made ? C.apart.nextOpen : T.region.next}</Button><Button disabled={busy} onClick={back}>{C.back}</Button></Acts>
      {separate && <p className="text-caption"><button type="button" className={LINK} disabled={busy} onClick={separate}>{S.apart.link}</button></p>}
    </>
  );
}

/** "Let Tidewater manage Amazon S3". */
export function ConfirmPage({ region, stack, same, later, fresh, made, hasFile, number, link, problem, busy, press }: { /** The one chosen for this setup. */ region: string;
  /** The name the step gives its stack. */ stack: string; /** `number` is the account this other tool is on in. */ same?: string; /** "Finish later". */ later?: ReactNode; /** To a new AWS account, while no account is known. */ fresh?: () => void;
  /** The name of the account made for Tidewater, when it is that one. */ made?: string; /** The file for these answers was downloaded. */ hasFile: boolean;
  /** The account the tool goes in, null when none is known. */ number: string | null; /** Tells the step that AWS is opened, and gives AWS's page. */ link: () => Promise<string>;
  problem: unknown; busy: boolean; press: Record<"download" | "back" | "noReturn", () => void> }) {
  const name = T.tools.s3[0], first = !!useAround()?.first;
  const way = useAwsWay({ page: "create-stack", region, stack, account: number });
  const steps: SetupStep[] = [...openIn(way, { page: "create-stack", account: number, region, busy, before: link }), ...buildSteps({ name, region, stack, file: C.aws.fileName, account: number, refuses: true, change: first && !same,
    download: <Download words={C.aws.download} again={T.confirm.again} has={hasFile} busy={busy} get={press.download} /> })];
  return (
    <>
      <ManageHead name={name} stack={stack} />
      <ManageCard account={number} name={made} known={!!same} steps={steps} undo={M.undo(stack, !!same)} />
      {problem != null && <Problem error={problem} />}
      <Acts><Button disabled={busy} onClick={press.back}>{C.back}</Button></Acts>
      <Others>{fresh && <Button disabled={busy} onClick={fresh}>{M.links.fresh}</Button>}<Button disabled={busy} onClick={press.noReturn}>{M.links.paste}</Button>{later}</Others>
    </>
  );
}
