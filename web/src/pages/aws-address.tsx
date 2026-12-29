import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { TEXT_LINK } from "@/components/blocks/aws-allow";
import { Loading, Problem } from "@/components/blocks/page-head";
import { ReadProblem, useFailure } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SubHead } from "@/components/ui/heading";
import { StatusPill } from "@/components/ui/status-pill";
import { getJson, postJson, putJson } from "@/lib/api";
import { usePressing } from "@/lib/once";
import { wordsOf } from "@/pages/aws-connection";
import { regionName } from "@/pages/first-run/connect-words";
import { AddressField, RegionField } from "@/pages/setup/account-parts";
import { OpenPage } from "@/pages/setup/aws/AwsSteps";
import { NextButton } from "@/pages/setup/aws/turn";
import { FactRows, StepCards, UseAccount, type SetupStep } from "@/pages/setup/look";
import { OpenIdc, useIdc } from "@/pages/sign-in/idc";
import { I } from "@/pages/sign-in/idc-words";
import { usePortal } from "@/pages/sign-in/state";
import { P } from "@/pages/sign-in/words";
import { useToast } from "@/shell/toast";
import { AccountNumber } from "@/components/ui/account-number";

// Settings > AWS connection, "Your AWS sign-in page": where people sign in to AWS (tidewater_console/team_aws.py). Drawn with the parts of the first setup.

/** Read and saved at this address; <this>/remove takes it away. */
export const ADDRESS_PATH = "/api/v1/settings/aws/address";
const KEY = ["settings-aws-address"];
const BOX = "acc-address", LIST = "acc-region";   // the two fields of setup/account-parts.tsx

interface Address {
  /** Where it came from: the settings file, an admin, the setup (tool: that tool's own), or nowhere yet. */
  from: "file" | "admin" | "setup" | ""; address: string; region: string; tool?: string; name?: string;
  /** Not added yet, but the sign-in file from AWS names the region of IAM Identity Center. */ known_region?: string;
}
interface Refused { problems: { address?: string; region?: string }; address: string; region: string; /** Typed again, it is taken. */ sure?: string }

/** The words of this part. */
export const S = {
  title: "Your AWS sign-in page", optional: "optional", added: "Added", notAdded: "Not added yet",
  what: "It’s the page where your team chooses an AWS account. With it, Tidewater’s buttons open AWS in the right account.",
  need: "You need it only when your team signs in to AWS through IAM Identity Center. If you’re the only person who uses Tidewater, you can leave it out.",
  safe: "The address isn’t a secret, and it doesn’t give anyone access by itself.",
  add: "Add your AWS sign-in page", short: "Three short steps. About 2 minutes.",
  address: "Address", region: "Region of IAM Identity Center", change: "Change", open: "Open your AWS sign-in page", remove: "Remove the address", removed: "The address is removed. Nothing changed in AWS.",
  saved: "Saved. There is nothing more to do here.", inSetup: "Tidewater saved both in the first setup. There is nothing more to do here.",
  withTool: (n: string) => `Tidewater saved both when you connected ${n}. There is nothing more to do here.`,
  field: "Address of your AWS sign-in page", help: "It isn’t a password.", shape: "https://…awsapps.com/start",
  whereRegion: "AWS shows it at the top right of IAM Identity Center.", fromTools: "Tidewater filled in the region your tools use.", fromFile: "Tidewater read it in the sign-in file AWS gave you.",
  other: "Change it if AWS shows another one.", inAddress: "It’s part of the address.",
} as const;

/** Where to find the address, step by step. */
export const FIND = {
  title: "Find the address in AWS",
  unknown: ["Use the AWS account that has IAM Identity Center", "Usually your main AWS account"], only: "If you have only one AWS account, it’s that one.", here: "Your AWS sign-in is in this account.",
  thatOne: "that account.",
  different: [["Does AWS show an “Enable” button?", "Then AWS opened another account or another region. Don’t choose Enable. A region is one of AWS’s locations, such as “N. Virginia”. Its name is at the top right of AWS, beside your account name. Choose it, and pick the region your company uses for IAM Identity Center."],
    ["Does your team not use IAM Identity Center?", "Then there is no such page, and you can leave this part out."]],
  dashboard: "The Dashboard of IAM Identity Center, with “Settings summary” on the right.",
  copy: "Copy the address", lines: ["Under “Settings summary”, find “AWS access portal URL”.", "Choose the copy button beside it."], ends: "An address that ends in awsapps.com/start.",
  paste: "Back here, paste it", undo: "This changes nothing in AWS. You can change or remove the address here at any time.",
} as const;

/** The region an address holds, read as the server reads it (tool_steps/aws_address.py). */
const IN_ADDRESS = /\.([a-z]{2}(?:-[a-z]+)+-\d)\.portal\.amazonaws\.com|\.portal\.([a-z]{2}(?:-[a-z]+)+-\d)\.app\.aws/i;
/** The region that stands in a sign-in address; "" when there is none. */
export const regionIn = (address: string) => { const m = IN_ADDRESS.exec(address); return (m?.[1] ?? m?.[2] ?? "").toLowerCase(); };

/** toolsRegion: only suggested, where AWS's sign-in file doesn't name the region. */
function Form({ now, toolsRegion, saved, cancel }: { now: Address; toolsRegion: string; saved: (a: Address) => void; cancel: () => void }) {
  const portal = usePortal();   // told in the first setup, but not saved here, as its region was not known
  const [typed, setTyped] = useState<string | null>(null), [picked, setPicked] = useState<string | null>(null);
  const [no, setNo] = useState<Refused | null>(null), { busy, problem: failed, press } = usePressing();
  const { hash } = useLocation();
  useEffect(() => { if (hash === "#address") document.getElementById(BOX)?.focus(); }, [hash]);
  const address = typed ?? (now.address || portal || ""), held = regionIn(address), region = held || (picked ?? (now.region || now.known_region || toolsRegion));
  const origin = now.region ? "" : now.known_region ? S.fromFile : toolsRegion ? S.fromTools : "";
  const save = () => press(async () => {
    const a = await putJson<Address | Refused>(ADDRESS_PATH, { address, region, sure: no?.sure ?? "" });
    if (!("problems" in a)) return saved(a);
    setNo(a);
    setTyped(a.address);
    document.getElementById(a.problems.address ? BOX : LIST)?.focus();
  });
  return (
    <form className="flex flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate>
      {failed != null && <Problem error={failed} />}
      <AddressField plain label={S.field} help={S.help} placeholder={S.shape} value={address} onChange={setTyped} wrong={no?.problems.address} />
      <RegionField label={S.region} value={region} fixed={!!held} onChange={setPicked} wrong={no?.problems.region}
        help={held ? S.inAddress : [S.whereRegion, origin, S.other].filter(Boolean).join(" ")} />
      <div className="flex flex-wrap gap-2.5"><NextButton type="submit" ready={!!address.trim()} disabled={busy} aria-busy={busy || undefined}>Save</NextButton><Button disabled={busy} onClick={cancel}>Cancel</Button></div>
    </form>
  );
}

/** The short steps on AWS; the last one is the form. */
function FindSteps({ form }: { form: SetupStep["does"] }) {
  const idc = useIdc(), main = idc.a.main;
  return (
    <Card className="flex flex-col gap-3.5">
      <SubHead className="text-[17px] font-semibold">{FIND.title}</SubHead>
      <UseAccount where="main" unknown={FIND.unknown}>{main ? FIND.here : FIND.only}</UseAccount>
      <StepCards where="main" steps={[
        { title: I.open, lines: [<OpenIdc key="open" idc={idc} />, main ? <>{I.signIn}{I.toAccount}<AccountNumber number={main} />.</> : I.signIn + FIND.thatOne], different: FIND.different, see: FIND.dashboard },
        { title: FIND.copy, lines: FIND.lines, see: FIND.ends },
        { where: "here", title: FIND.paste, does: form },
      ]} />
      <p className="text-[13px] text-muted">{FIND.undo}</p>
    </Card>
  );
}

/** The saved address with Open, Change and Remove. One from the settings file can only be opened. */
function Saved({ now, change, remove, busy }: { now: Address; change: () => void; remove: () => void; busy: boolean }) {
  const fixed = now.from === "file";
  const said = fixed ? P.beyond.fileSettings : now.from !== "setup" ? S.saved : now.tool ? S.withTool(wordsOf({ tool: now.tool, name: now.name || "a tool" }).full) : S.inSetup;
  return (
    <>
      <FactRows rows={[{ name: S.address, value: <span dir="ltr" className="font-mono text-[13px]">{now.address}</span>, does: !fixed && <button type="button" className={TEXT_LINK} onClick={change}>{S.change}</button> },
        { name: S.region, value: regionName(now.region) }]} />
      <p className="text-[13px] text-muted">{said} {S.safe}</p>
      <div className="flex flex-wrap gap-2.5"><OpenPage href={now.address} words={S.open} aside />{!fixed && <Button disabled={busy} onClick={remove}>{S.remove}</Button>}</div>
    </>
  );
}

/** The part itself: the form while there is no address or it is being changed, else what is saved. */
export function TeamSignIn({ toolsRegion }: { /** The region the tools use, "" when it isn't known. */ toolsRegion: string }) {
  const qc = useQueryClient(), toast = useToast(), { hash } = useLocation();
  const q = useQuery({ queryKey: KEY, queryFn: () => getJson<Address>(ADDRESS_PATH) });
  const failure = useFailure("settings-aws-address", q);
  const [editing, setEditing] = useState(hash === "#address"), { busy, problem: failed, press } = usePressing();
  const now = q.data;
  const put = (a: Address, said: string) => {
    qc.setQueryData(KEY, a);
    void qc.invalidateQueries({ queryKey: ["plugins"] });       // an open files page no longer asks for the address, or asks again
    void qc.invalidateQueries({ queryKey: ["setup-place"] });   // the server changed the setup's copy too, which the buttons to AWS use
    setEditing(false);
    toast(said, "ok");
  };
  const remove = () => press(async () => put(await postJson<Address>(`${ADDRESS_PATH}/remove`, {}), S.removed));
  if (!now) return failure ? <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} /> : <Loading what="your AWS sign-in page" />;
  const added = !!now.from, open = editing && now.from !== "file";
  const form = <Form now={now} toolsRegion={toolsRegion} saved={(a) => put(a, "Saved.")} cancel={() => setEditing(false)} />;
  return (
    <>
      <Card className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <SubHead className="text-[17px] font-semibold">{S.title}{!added && <> <span className="text-[12px] font-normal text-muted">{S.optional}</span></>}</SubHead>
          <StatusPill tone={added ? "ok" : "warn"}>{added ? S.added : S.notAdded}</StatusPill>
        </div>
        {added && open ? form : <p>{S.what}</p>}
        {failed != null && <Problem error={failed} />}
        {added && !open && <Saved now={now} busy={busy} change={() => setEditing(true)} remove={() => void remove()} />}
        {!added && <p className="text-muted">{S.need} {S.safe}</p>}
        {!added && !open && <><div><Button variant="primary" onClick={() => setEditing(true)}>{S.add}</Button></div><p className="text-[13px] text-muted">{S.short}</p></>}
      </Card>
      {!added && open && <FindSteps form={form} />}
    </>
  );
}
